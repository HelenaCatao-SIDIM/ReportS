# Painéis do Superset no ReportS

Os painéis do Superset (evidências, consultas…) abrem **dentro do ReportS**, na tela **Administração → Painéis**, sempre filtrados
pelo cliente escolhido. Este guia diz o que configurar no **servidor do Superset**, no **servidor do ReportS** e nas telas do ReportS.

Tudo aqui foi testado em 30/11/2026 com o **Superset 6.1.0** e o SDK `@superset-ui/embedded-sdk` 0.4.0. O teste usou o ReportS e o
Superset em endereços de sites diferentes, como em produção. Com um painel de teste, o filtro do cliente valeu em todos os gráficos e
nos filtros nativos (Tipo e Período).

## Como funciona

O Superset fica num servidor e o ReportS em outro. Há **dois caminhos** entre eles, e os dois precisam funcionar:

1. **Servidor do ReportS → Superset (API).** O ReportS entra no Superset com um **usuário de serviço** e pede um **acesso de
   convidado** para um painel. Esse acesso já leva o **filtro do cliente** (ex.: `municipio = 'Mariana'`), que o Superset aplica em
   todas as consultas do painel. O usuário e a senha ficam só no servidor do ReportS.
2. **Navegador de quem usa o ReportS → Superset.** A tela Painéis abre uma janela (iframe) com o endereço do Superset, que carrega o
   painel com o acesso de convidado. O acesso vale 5 minutos e é renovado sozinho enquanto a tela está aberta. Ele abre só aquele painel,
   só com aquele filtro.

Por isso, o Superset precisa estar em **https** e acessível **pelo servidor do ReportS e pelo navegador** das pessoas.

O filtro do cliente nunca vem do navegador: o servidor do ReportS monta o filtro a partir do cadastro. Se o cliente não tem o nome no
Superset cadastrado, o painel **não abre**, em vez de abrir sem filtro.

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

### 1.2 Papéis e usuário (Settings → List Roles e List Users)

Crie **dois papéis**:

| Papel | Permissões | Para quê |
|---|---|---|
| **ReportS Convidado** | `can read on Dashboard`, `can read on Chart`, `can read on CurrentUserRestApi`, `can log on Superset` | Quem abre um painel pelo ReportS. Não precisa de acesso a banco nem a dataset: o acesso de convidado já libera só as tabelas daquele painel, com o filtro do cliente. |
| **ReportS Serviço** | `can grant guest token on SecurityRestApi`, `can read on SecurityRestApi` | O ReportS pedir os acessos de convidado. |

Nas versões 5 e 6 do Superset, a tela de papéis mostra as permissões **sem o "on"** (ex.: `can read Dashboard`). A busca procura só por
um pedaço: o nome do objeto (`SecurityRestApi`, `Dashboard`) ou o da permissão com sublinhados (`can_grant_guest_token`). Digitando a
frase inteira, ela não acha nada. O que digitar:

| Digite na busca | Escolha |
|---|---|
| `SecurityRestApi` | `can grant guest token SecurityRestApi` e `can read SecurityRestApi` |
| `Dashboard` | `can read Dashboard` (só esse; não os que terminam em `FilterStateRestApi`, `PermalinkRestApi`…) |
| `Chart` | `can read Chart` |
| `CurrentUserRestApi` | `can read CurrentUserRestApi` |
| `can_log` | `can log Superset` |

Se nem `SecurityRestApi` aparece na busca, as permissões ainda não foram registradas no banco do Superset: rode `superset init` (no
Docker, `docker compose exec superset superset init`; o nome do serviço pode ser outro) e reinicie o Superset. O `superset init` devolve
os papéis prontos do Superset (Admin, Alpha, Gamma, sql_lab, Public) às permissões padrão; papéis criados por vocês, como os do ReportS,
não mudam.

**Se a tela de papéis mostra "There was an error while fetching permissions"**, a lista de permissões nem carrega. Os dois papéis podem
ser criados pelo terminal do servidor do Superset, sem essa tela. No Docker, na pasta do `docker-compose.yml` (troque `superset` pelo nome
do serviço, se for outro):

```bash
docker compose exec -T superset python - <<'EOF'
from superset.app import create_app

app = create_app()
with app.app_context():
    from superset import db, security_manager as sm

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
                print(f"NAO EXISTE: {permissao} on {recurso}")
                continue
            sm.add_permission_role(papel, pv)
            print(f"ok: {nome} -> {permissao} on {recurso}")
    db.session.commit()
    if faltou:
        print("Faltou permissao: rode 'superset init', reinicie e rode este script de novo.")
EOF
```

- Ele usa o papel se já existir e só acrescenta o que falta; pode rodar de novo sem problema. Testado no Superset 6.1.
- Precisam sair **seis linhas `ok:`**. Uma linha `NAO EXISTE` quer dizer que falta o `superset init` (acima).
- Sem Docker: rode o mesmo trecho com o `python` do ambiente do Superset, com as mesmas variáveis do serviço (como `SUPERSET_CONFIG_PATH`).

Depois crie um **usuário** (Settings → List Users → +), por exemplo `reports`, com o papel **ReportS Serviço** e uma senha forte. Esse
usuário não vê painéis; só pede os acessos. A senha vai para o servidor do ReportS (passo 2), **nunca** para o chat, e-mail ou Git.

O usuário precisa ser do próprio Superset (login com senha). Se o Superset confere senhas no **LDAP**, use `SUPERSET_PROVEDOR=ldap` no
passo 2. Login só por OAuth (Google, Microsoft) não serve para o usuário de serviço.

### 1.3 Em cada painel (Evidências, Consultas…)

1. Abra o painel → **⋯** (canto superior direito) → **Embed dashboard**.
2. Em **Allowed domains**, informe `https://reports.sidim.com.br` e clique em **Enable embedding**.
3. Copie o **id** que aparece (formato `a02a6290-8831-4237-a405-aa306a97e25d`). Ele vai no cadastro do painel no ReportS.

E confira a **coluna do cliente**:

- Todas as tabelas (datasets) usadas pelos gráficos do painel precisam ter a coluna que diz de qual cliente é cada linha, **com o mesmo
  nome** (ex.: `municipio`). O filtro do cliente usa essa coluna em todos os gráficos; um gráfico cuja tabela não tem a coluna mostra erro.
- Os valores dessa coluna são os que vão em **Nomes no Superset**, no cadastro de cada cliente (passo 3), exatamente como estão no Superset.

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
  `/superset/welcome` no fim. O servidor do ReportS também precisa alcançá-lo.
- Em produção precisa ser `https://`: o navegador bloqueia uma janela `http://` dentro de uma página `https://`.
- Depois de mudar o `.env.local`, reinicie o serviço (`sudo systemctl restart reports-web`) ou rode o `bin/deploy`.
- Sem as três variáveis, as telas avisam o que falta e nada mais muda.

## 3. No ReportS (telas)

1. **Administração → Configurações → Painéis do Superset** (`reports.relatorios.gerenciar`): **Novo painel** com o nome (ex.:
   Evidências), o **id de embed** do passo 1.3 e a **coluna do cliente** (ex.: `municipio`). Clique em **Testar conexão**: o ReportS entra
   no Superset e confere se cada painel pode ser embutido.
2. **Clientes → Editar → Nomes no Superset** (`reports.clientes.cadastrar`): como o cliente aparece na coluna do cliente
   (ex.: `Mariana`). Um por linha se aparece de mais de um jeito.
3. **Painéis** (`reports.paineis.ver`): escolha o cliente e o painel. Quem não tem a permissão não vê o menu. O papel Administrador
   do SINC já tem todas as permissões; para outros papéis, acrescente `reports.paineis.ver` no Admin do SINC.

## Se algo der errado

| O que aparece | Causa provável | O que fazer |
|---|---|---|
| "O Superset recusou o usuário e a senha do ReportS" | Usuário ou senha errados, ou usuário que não é do Superset (LDAP/OAuth) | Confira `SUPERSET_USUARIO`, `SUPERSET_SENHA` e `SUPERSET_PROVEDOR` |
| "erro 403 ao pedir o token CSRF" | O papel ReportS Serviço não tem `can read on SecurityRestApi` | Passo 1.2 |
| "não tem a permissão can grant guest token" | O papel ReportS Serviço não tem `can grant guest token on SecurityRestApi` | Passo 1.2 |
| "O Superset não encontrou este painel para embutir" | Id de embed errado, embed desligado no painel ou `EMBEDDED_SUPERSET` desligado | Passos 1.1 e 1.3 |
| "Não foi possível falar com o Superset" | Endereço errado, Superset fora do ar ou bloqueado para o servidor do ReportS | Confira o `SUPERSET_URL` e a rede |
| A janela fica cinza ou diz que o endereço "recusou a conexão" | Falta o `frame-ancestors` (ou o nginx do Superset manda `X-Frame-Options`) | Passo 1.1 |
| A janela mostra erro 403 do Superset | `https://reports.sidim.com.br` não está em **Allowed domains** do painel | Passo 1.3 |
| "Something went wrong with embedded authentication" | O papel ReportS Convidado não existe, o `GUEST_ROLE_NAME` está com outro nome ou faltam permissões | Passos 1.1 e 1.2 |
| Gráficos com "Data error — Forbidden" | O papel ReportS Convidado não tem `can read on Chart` | Passo 1.2 |
| Gráfico com erro de coluna | Uma tabela do painel não tem a coluna do cliente | Passo 1.3 |
| O painel abre, mas vazio | Os Nomes no Superset do cliente não batem exatamente com os dados (maiúsculas, acentos, espaços) | Passo 3.2 |

Se a versão do Superset de vocês for bem mais antiga que a 6.1 e o painel não abrir mesmo com tudo acima, informe a versão: o SDK que o
ReportS usa pode precisar acompanhar a versão do Superset.

## Próximo passo (ainda não feito)

Na emissão do relatório do mês, gerar a imagem do painel filtrado pelo cliente e pelo mês e guardá-la na versão do relatório, como as
fotos das visitas. A imagem precisa ser gerada no servidor, porque o navegador não deixa o ReportS capturar o que está dentro da
janela do Superset.
