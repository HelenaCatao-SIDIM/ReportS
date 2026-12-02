# Painéis do Superset no ReportS

Os painéis do Superset (evidências, consultas…) abrem **dentro do ReportS**, na tela **Administração → Painéis**. Cada cliente tem o
**próprio painel** de cada tipo no Superset (o banco de cada cliente é separado), e o ReportS abre o painel do cliente escolhido. Este guia
diz o que configurar no **servidor do Superset**, no **servidor do ReportS** e nas telas do ReportS.

Tudo aqui foi testado com o **Superset 6.1.0** e o SDK `@superset-ui/embedded-sdk` 0.4.0. Os testes usaram o ReportS e o Superset em
endereços de sites diferentes, como em produção, com um banco e um painel por cliente. Os passos 1.1 e 1.2 também já rodaram no
Superset da SIDIM (6.1.0, em Docker) em 02/12/2026.

## Como funciona

O Superset fica num servidor e o ReportS em outro. Há **dois caminhos** entre eles, e os dois precisam funcionar:

1. **Servidor do ReportS → Superset (API).** O ReportS entra no Superset com um **usuário de serviço** e pede um **acesso de
   convidado** para o painel do cliente. O usuário e a senha ficam só no servidor do ReportS.
2. **Navegador de quem usa o ReportS → Superset.** A tela Painéis abre uma janela (iframe) com o endereço do Superset, que carrega o
   painel com o acesso de convidado. O acesso vale 5 minutos e é renovado sozinho enquanto a tela está aberta. Ele abre **só aquele
   painel**.

Por isso, o Superset precisa estar em **https** e acessível **pelo servidor do ReportS e pelo navegador** das pessoas.

Qual painel abre nunca vem do navegador: o servidor do ReportS pega no cadastro do cliente o id do painel daquele cliente. Um id de painel
só pode estar em **um** cliente, para nunca abrir o painel de um cliente no de outro.

## 1. No servidor do Superset (uma vez)

### 1.1 `superset_config.py`

Acrescente ao `superset_config.py` do Superset (ou ajuste, se as chaves já existirem) e **reinicie o Superset**:

```python
import copy
from superset.config import TALISMAN_CONFIG as _TALISMAN_PADRAO

# Liga os painéis embutidos (mantenha os outros recursos que você já liga aqui).
FEATURE_FLAGS = {
    "EMBEDDED_SUPERSET": True,
}

# Papel de quem abre um painel pelo ReportS (criado no passo 1.2).
GUEST_ROLE_NAME = "ReportS Convidado"

# Segredo que assina os acessos de convidado: texto aleatório longo, só no Superset (não vai para o ReportS).
# Para gerar: python3 -c "import secrets; print(secrets.token_urlsafe(48))"
GUEST_TOKEN_JWT_SECRET = "<cole aqui o texto gerado>"
GUEST_TOKEN_JWT_EXP_SECONDS = 300

# Deixa o ReportS abrir o Superset dentro da página dele.
TALISMAN_CONFIG = copy.deepcopy(_TALISMAN_PADRAO)
TALISMAN_CONFIG["content_security_policy"]["frame-ancestors"] = ["'self'", "https://reports.sidim.com.br"]
```

- Se o seu `superset_config.py` **já define** `FEATURE_FLAGS` ou `TALISMAN_CONFIG`, não crie outro: acrescente `"EMBEDDED_SUPERSET": True`
  no que existe e a linha do `frame-ancestors` no `TALISMAN_CONFIG` de vocês.
- Se ele tem `TALISMAN_ENABLED = False`, a linha do `frame-ancestors` não é necessária (o Superset não manda essas proteções).
- Sem o `frame-ancestors`, o navegador recusa abrir o Superset dentro do ReportS (o Superset manda `X-Frame-Options: SAMEORIGIN`
  por padrão; o `frame-ancestors` libera só o endereço do ReportS).
- Se há um **nginx** na frente do Superset que acrescenta `X-Frame-Options` ou `Content-Security-Policy` por conta própria, ele
  precisa deixar passar o `frame-ancestors` acima (ou não mandar esses cabeçalhos).

Para conferir, de qualquer computador: `curl -sI https://<endereço-do-superset>/login/ | grep -i content-security-policy` precisa
mostrar `frame-ancestors 'self' https://reports.sidim.com.br`.

### 1.2 Papéis

São **dois papéis**:

| Papel | Permissões | Para quê |
|---|---|---|
| **ReportS Convidado** | `can read on Dashboard`, `can read on Chart`, `can read on CurrentUserRestApi`, `can log on Superset` | Quem abre um painel pelo ReportS. Não precisa de acesso a banco nem a dataset: o acesso de convidado já libera só as tabelas daquele painel. |
| **ReportS Serviço** | `can grant guest token on SecurityRestApi`, `can read on SecurityRestApi` | O ReportS pedir os acessos de convidado. |

O jeito mais seguro de criá-los é pelo terminal do servidor do Superset. Antes, rode `superset init` uma vez (no Docker:
`docker exec -it superset superset init`, trocando `superset` pelo nome do contêiner) e reinicie o Superset: ele registra as permissões
que faltam no banco do Superset. O `superset init` devolve os papéis prontos do Superset (Admin, Alpha, Gamma, sql_lab, Public) às
permissões padrão; papéis criados por vocês não mudam.

Depois rode (no Docker; troque `superset` pelo nome do contêiner):

```bash
docker exec -i superset python - <<'EOF'
from superset.app import create_app

app = create_app()
with app.app_context():
    from superset import db, security_manager as sm
    from superset.extensions import feature_flag_manager

    print("== versao:", app.config.get("VERSION_STRING"))
    print("== EMBEDDED_SUPERSET ligado:", feature_flag_manager.is_feature_enabled("EMBEDDED_SUPERSET"))
    print("== GUEST_ROLE_NAME:", app.config.get("GUEST_ROLE_NAME"))
    papeis = {
        "ReportS Serviço": [
            ("can_grant_guest_token", "SecurityRestApi"),
            ("can_read", "SecurityRestApi"),
        ],
        "ReportS Convidado": [
            ("can_read", "Dashboard"),
            ("can_read", "Chart"),
            ("can_read", "CurrentUserRestApi"),
            ("can_log", "Superset"),
        ],
    }
    faltou = False
    for nome, permissoes in papeis.items():
        papel = sm.find_role(nome) or sm.add_role(nome)
        for permissao, recurso in permissoes:
            pv = sm.find_permission_view_menu(permissao, recurso)
            if pv is None:
                faltou = True
                print(f"== NAO EXISTE: {permissao} on {recurso}")
                continue
            sm.add_permission_role(papel, pv)
            print(f"== ok: {nome} -> {permissao} on {recurso}")
    db.session.commit()
    if faltou:
        print("== Faltou permissao: rode 'superset init', reinicie e rode este comando de novo.")
EOF
```

- No fim saem as linhas que começam com `==`: a versão, `EMBEDDED_SUPERSET ligado: True` (o passo 1.1 foi carregado),
  `GUEST_ROLE_NAME: ReportS Convidado` e **seis linhas `ok:`**.
- Ele usa o papel se já existir e só acrescenta o que falta; pode rodar de novo sem problema.
- Sem Docker: rode a parte `python - <<'EOF' … EOF` no ambiente do Superset, com as mesmas variáveis do serviço (como `SUPERSET_CONFIG_PATH`).

**Pela tela (Settings → List Roles), se preferir:** nas versões 5 e 6, a tela mostra as permissões **sem o "on"** (ex.: `can read
Dashboard`) e a busca procura só por um pedaço do nome; a frase inteira não acha nada. Digite `SecurityRestApi`, `Dashboard`, `Chart`,
`CurrentUserRestApi` ou `can_log` e escolha as da tabela acima. Se aparecer "There was an error while fetching permissions", use o
comando acima.

### 1.3 Usuário de serviço (Settings → List Users → + User)

Crie um usuário, por exemplo `reports`, com **só** o papel **ReportS Serviço** e uma senha forte. Esse usuário não vê painéis; só pede os
acessos. A senha vai para o servidor do ReportS (passo 2), **nunca** para o chat, e-mail ou Git.

O usuário precisa ser do próprio Superset (login com senha). Se o Superset confere senhas no **LDAP**, use `SUPERSET_PROVEDOR=ldap` no
passo 2. Login só por OAuth (Google, Microsoft) não serve para o usuário de serviço.

### 1.4 O painel de cada cliente

Cada painel que vai abrir no ReportS (ex.: **Evidências Mariana**, **Consultas Mariana**, **Evidências Juatuba**…) precisa do **Embed
dashboard** ligado, com o endereço do ReportS, e o **id** que o Superset mostra ali vai para o cadastro do cliente no ReportS.

**Um por um, pela tela:** abra o painel → **⋯** (canto superior direito) → **Embed dashboard** → em **Allowed domains** informe
`https://reports.sidim.com.br` → **Enable embedding** → copie o **id** (formato `a02a6290-8831-4237-a405-aa306a97e25d`).

**Todos de uma vez, pelo terminal:** o comando abaixo liga o Embed dashboard nos painéis cujo título tem algum dos textos de `TITULOS`
(maiúsculas e acentos não importam) e lista o título e o id de cada um. Ajuste `TITULOS` ao jeito que vocês dão nome aos painéis.

```bash
docker exec -i superset python - <<'EOF'
from superset.app import create_app

# Painéis cujo título tem algum destes textos (maiúsculas e acentos não importam).
TITULOS = ["Evidências", "Consultas"]
# Endereço do ReportS: o único site que pode abrir estes painéis dentro da página dele.
DOMINIO = "https://reports.sidim.com.br"

app = create_app()
with app.app_context():
    import unicodedata
    from superset import db
    from superset.daos.dashboard import EmbeddedDashboardDAO
    from superset.models.dashboard import Dashboard

    def simples(texto):
        return unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode().lower()

    alvos = [simples(t) for t in TITULOS]
    achados = 0
    for painel in db.session.query(Dashboard).order_by(Dashboard.dashboard_title):
        if not any(a in simples(painel.dashboard_title) for a in alvos):
            continue
        atual = painel.embedded[0] if painel.embedded else None
        if atual is None:
            dominios = [DOMINIO]
        elif not atual.allowed_domains or DOMINIO in atual.allowed_domains:
            dominios = atual.allowed_domains  # já liberado (lista vazia = qualquer site): não mexe
        else:
            dominios = atual.allowed_domains + [DOMINIO]
        embed = EmbeddedDashboardDAO.upsert(painel, dominios)
        db.session.flush()
        achados += 1
        print(f"== {painel.dashboard_title} | {embed.uuid}")
    db.session.commit()
    print(f"== {achados} painel(is).")
EOF
```

- Sai uma linha `== título | id` por painel. O id não é segredo.
- Painel que já tinha o embed ligado mantém o mesmo id e os sites que já estavam liberados; só ganha o endereço do ReportS se faltava.
- Pode rodar de novo (ex.: depois de criar o painel de um cliente novo): os ids não mudam.

O idioma da tela do painel (botões como "Apply filters") é o configurado no próprio Superset.

## 2. No servidor do ReportS

No `.env.local` do servidor (modo 600; veja "Publicação" no README):

```bash
SUPERSET_URL=https://<endereço do Superset>
SUPERSET_USUARIO=reports
SUPERSET_SENHA=<senha do usuário reports no Superset>
# SUPERSET_PROVEDOR=ldap   # só se o Superset confere as senhas no LDAP
```

- `SUPERSET_URL` é o endereço que o **navegador** abre (o mesmo que vocês usam para entrar no Superset), sem `/login` nem
  `/superset/welcome` no fim. O servidor do ReportS também precisa alcançá-lo: `curl -sS https://<endereço-do-superset>/health`, rodado
  no servidor do ReportS, precisa responder `OK`.
- Em produção precisa ser `https://`: o navegador bloqueia uma janela `http://` dentro de uma página `https://`.
- Depois de mudar o `.env.local`, reinicie o serviço (`sudo systemctl restart reports-web`) ou rode o `bin/deploy`.
- Sem as três variáveis, as telas avisam o que falta e nada mais muda.

## 3. No ReportS (telas)

1. **Administração → Configurações → Painéis do Superset** (`reports.relatorios.gerenciar`): **Novo painel** para cada tipo (ex.:
   Evidências, Consultas). É só o nome; o id fica no cliente.
2. **Clientes → Editar → Painéis do Superset** (`reports.clientes.cadastrar`): um campo por tipo de painel; cole o id do painel daquele
   cliente (passo 1.4). Vazio = o painel não aparece para o cliente. O ReportS recusa um id que já está em outro cliente.
3. **Configurações → Testar conexão**: o ReportS entra no Superset e confere se o painel de cada cliente pode ser embutido; mostra só os
   que têm problema, com o nome do cliente.
4. **Painéis** (`reports.paineis.ver`): escolha o cliente; aparecem os painéis dele. Quem não tem a permissão não vê o menu. O papel
   Administrador do SINC já tem todas as permissões; para outros papéis, acrescente `reports.paineis.ver` no Admin do SINC.

## Se algo der errado

| O que aparece | Causa provável | O que fazer |
|---|---|---|
| "O Superset recusou o usuário e a senha do ReportS" | Usuário ou senha errados, ou usuário que não é do Superset (LDAP/OAuth) | Confira `SUPERSET_USUARIO`, `SUPERSET_SENHA` e `SUPERSET_PROVEDOR` |
| "erro 403 ao pedir o token CSRF" | O papel ReportS Serviço não tem `can read on SecurityRestApi` | Passo 1.2 |
| "não tem a permissão can grant guest token" | O papel ReportS Serviço não tem `can grant guest token on SecurityRestApi` | Passo 1.2 |
| "O Superset não encontrou este painel para embutir" | Id errado no cadastro do cliente, embed desligado no painel ou `EMBEDDED_SUPERSET` desligado | Passos 1.1 e 1.4 |
| "Não foi possível falar com o Superset" | Endereço errado, Superset fora do ar ou bloqueado para o servidor do ReportS | Confira o `SUPERSET_URL` e a rede |
| A janela fica cinza ou diz que o endereço "recusou a conexão" | Falta o `frame-ancestors` (ou o nginx do Superset manda `X-Frame-Options`) | Passo 1.1 |
| A janela mostra erro 403 do Superset | `https://reports.sidim.com.br` não está em **Allowed domains** do painel | Passo 1.4 |
| "Something went wrong with embedded authentication" | O papel ReportS Convidado não existe, o `GUEST_ROLE_NAME` está com outro nome ou faltam permissões | Passos 1.1 e 1.2 |
| Gráficos com "Data error — Forbidden" | O papel ReportS Convidado não tem `can read on Chart` | Passo 1.2 |
| O painel de um cliente mostra os dados de outro | Id de painel trocado no cadastro do cliente | Confira o id em Clientes → Editar com o título que o passo 1.4 lista |
| Na tela de papéis, "There was an error while fetching permissions" | Permissões não registradas ou a busca da tela falhou | `superset init` e o comando do passo 1.2 |

Se a versão do Superset de vocês for bem mais antiga que a 6.1 e o painel não abrir mesmo com tudo acima, informe a versão: o SDK que o
ReportS usa pode precisar acompanhar a versão do Superset.

## Próximo passo (ainda não feito)

Na emissão do relatório do mês, gerar a imagem do painel do cliente com o período do mês e guardá-la na versão do relatório, como as
fotos das visitas. A imagem precisa ser gerada no servidor, porque o navegador não deixa o ReportS capturar o que está dentro da janela do
Superset.
