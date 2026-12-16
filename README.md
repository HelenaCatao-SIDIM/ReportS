# ReportS

Sistema web responsivo para registrar e comprovar o comparecimento dos técnicos de suporte da SIDIM nos clientes:
do check-in em campo até o relatório periódico aprovado pelo cliente (que libera o faturamento).

Três interfaces:

- **Administração** (computador; as telas que cada pessoa vê dependem das permissões): usuários e permissões (aviso do SINC), clientes (sistemas e contratos, estabelecimentos), aprovadores, temas, equipes (com os temas mínimos), participantes, gestão de visitas e relatórios.
- **App do Técnico** (celular ou computador): check-in com GPS e foto (escolhendo o cliente e o sistema), tela de presença em que os próprios participantes buscam o nome e assinam (quando o contrato exige), temas do sistema, anotações durante a visita, fotos extras, check-out e histórico.
- **Aprovação** (cliente, sem login): página aberta pelo link do e-mail para aprovar o relatório ou pedir ajuste.

Tecnologia: Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 + shadcn/ui (Base UI). PDF com `@react-pdf/renderer`.

## Situação atual: Fase 4, com banco de dados

Desde 30/10/2026 os dados ficam no PostgreSQL, em dois bancos (plano "Plataforma SIDIM", Fase 4):

- **`plataforma`**, comum com o SINC, que define a estrutura dele: sistemas, usuários da SIDIM, papéis e permissões, clientes,
  sistemas do cliente e participantes. O ReportS lê e grava só as colunas liberadas ao seu usuário de banco (ADR-035 do SINC).
- **`reports`**, só do ReportS, com migrações próprias: estabelecimentos, contratos, aprovadores, temas, CBO, visitas,
  relatórios, links de aprovação, arquivos e e-mails.

Login com o e-mail e a senha do cadastro único (os mesmos do SINC); usuários, papéis e senhas são gerenciados no Admin do SINC.
Fotos, assinaturas e PDFs ficam no disco do servidor (`ARQUIVOS_DIR`). Os e-mails ficam registrados no banco e aparecem em
**Administração → Caixa de saída**; o envio real é pelo SMTP da SIDIM. A tabela CBO oficial é carregada por script.

**No ar desde 30/10/2026** em https://reports.sidim.com.br (servidor do SINC), com a tabela CBO oficial carregada (2.694 ocupações) e o login
testado no celular, com https. O desenho do servidor está no ADR-036 do SINC; como ficou e o que se aprendeu, em `MELHORIAS.md`
("Publicação no servidor: como ficou").

## Como rodar no seu computador

Pré-requisitos: [Node.js](https://nodejs.org) 22 (o Prisma 7 pede 20.19 ou mais novo), PostgreSQL 16, [Git](https://git-scm.com)
e o **SINC de desenvolvimento** rodando no mesmo PostgreSQL, com o banco `plataforma` migrado (é ele que cria as tabelas comuns e os
usuários).

1. Usuário e banco do ReportS (uma vez; troque a senha):

   ```bash
   sudo -u postgres psql -c "CREATE ROLE reports LOGIN PASSWORD 'senha-dev'"
   sudo -u postgres createdb -O reports reports_development
   ```

   No SINC, aplique as permissões desse usuário na plataforma: `bin/rails plataforma:permissoes_reports`.

2. Projeto:

   ```bash
   git clone https://github.com/HelenaCatao-SIDIM/ReportS.git
   cd ReportS
   npm install          # também gera os clientes do Prisma (src/generated/, fora do Git)
   ```

3. Crie o arquivo `.env.local` na raiz do projeto (ele não vai para o Git porque guarda segredos). O comando abaixo funciona em
qualquer terminal, inclusive no PowerShell do Windows; depois acrescente as linhas dos bancos:

```bash
node -e "require('fs').writeFileSync('.env.local', 'SESSION_SECRET=' + require('crypto').randomBytes(32).toString('base64') + '\nAPP_URL=http://localhost:3000\n')"
```

Outra opção: copiar o `.env.example` para `.env.local` e preencher os valores.

```bash
REPORTS_DATABASE_URL=postgresql://reports:senha-dev@localhost:5432/reports_development
PLATAFORMA_DATABASE_URL=postgresql://reports:senha-dev@localhost:5432/plataforma_development
SINC_URL=http://localhost:3001
ARQUIVOS_DIR=./tmp/arquivos
```

Não use `> .env.local` no PowerShell: ele grava o arquivo em UTF-16, o Next.js não o lê, a chave de sessão fica vazia e o login
quebra com "Zero-length key". Ao acrescentar variáveis depois, cada uma fica em uma linha própria (confira se duas não ficaram grudadas).

- `SESSION_SECRET`: chave usada para assinar a sessão de login (qualquer texto aleatório longo).
- `APP_URL`: endereço usado nos links dos e-mails de aprovação.
- `REPORTS_DATABASE_URL` e `PLATAFORMA_DATABASE_URL`: os dois bancos, com o mesmo usuário `reports`.
- `SINC_URL`: endereço do SINC, para o "Esqueci minha senha" e o aviso da tela "Usuários e permissões" (padrão `https://sinc.sidim.com.br`).
  A tela de login é gerada no build: em produção, a variável precisa estar definida antes do `npm run build`.
- `ARQUIVOS_DIR`: pasta das fotos, assinaturas e PDFs (em desenvolvimento, `./tmp/arquivos`; em produção, obrigatória e fora do projeto).

4. Banco do ReportS, catálogo de permissões e dados de exemplo:

```bash
npm run db:migrate             # cria as tabelas do banco reports
npm run permissoes:registrar   # grava as permissões reports.* na plataforma
npm run db:exemplo             # só em desenvolvimento: CBO de amostra, temas, aprovadores, estabelecimentos e contratos
```

### Sem o SINC: ambiente de teste no seu computador

Quem não tem o SINC de desenvolvimento pode criar um banco `plataforma` **de teste**, só para rodar e analisar o ReportS. O comando
`npm run db:ambiente-teste` cria as tabelas (a partir do `prisma/plataforma/schema.prisma`) e dados de exemplo: 4 sistemas, 2 clientes
(Prefeitura de Vale Verde, com SERP e SCA; Clínica Bem Viver, com Saúde), participantes confirmados e 3 usuários, todos com a senha
`sidim123`: `admin@teste.local` (Administrador), `coord@teste.local` (só visitas) e `tecnico@teste.local` (só o App do Técnico).

Ele **recusa** rodar se o banco não é do próprio computador, se o nome tem "prod" ou se o banco já tem tabelas (o do SINC tem). Para
recomeçar, apague o banco e crie de novo. A estrutura verdadeira da plataforma continua sendo do SINC.

No Windows (PowerShell), com o PostgreSQL 16 instalado (anote a senha do usuário `postgres`; ela é pedida nos três primeiros comandos).
Se o seu PostgreSQL está em outra pasta, ajuste o caminho:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE ROLE reports LOGIN PASSWORD 'senha-dev'"
& "C:\Program Files\PostgreSQL\16\bin\createdb.exe" -U postgres -O reports reports_development
& "C:\Program Files\PostgreSQL\16\bin\createdb.exe" -U postgres -O reports plataforma_development

node -e "const c=require('crypto');require('fs').writeFileSync('.env.local',['SESSION_SECRET='+c.randomBytes(32).toString('base64'),'APP_URL=http://localhost:3000','REPORTS_DATABASE_URL=postgresql://reports:senha-dev@localhost:5432/reports_development','PLATAFORMA_DATABASE_URL=postgresql://reports:senha-dev@localhost:5432/plataforma_development','SINC_URL=http://localhost:3001','ARQUIVOS_DIR=./tmp/arquivos'].join('\n')+'\n')"

npm install
npm run db:migrate
npm run db:ambiente-teste
npm run db:exemplo
npm run dev
```

Depois abra http://localhost:3000. O contrato do **SCA** é "nominal" e sem CPF, o mais simples para testar uma visita (os de SERP e Saúde exigem
assinatura e CPF). O GPS funciona em `localhost`; sem permissão de localização, use "Treinamento online". Login do participante no Saúde (na tela de presença): sempre ligado, para todos os clientes do Saúde, com o endereço de cada um tirado do diretório de servidores do Saúde, sempre em `https://` (veja `docs/regras.md`). Roteiros: cronograma, `docs/teste-cronograma.md`; presença em autoatendimento, `docs/teste-presenca.md`.

Opcional — **localização por CEP** (desligada por padrão; com ela desligada, nada muda):

```bash
LOCALIZACAO_POR_CEP=true
CARIMBO_FOTO=true
GEOCODING_USER_AGENT=SIDIM-Visitas/1.0 (contato@sidimsistemas.com.br)
```

- `LOCALIZACAO_POR_CEP`: converte a coordenada do check-in/check-out em **CEP + endereço** e mostra o CEP
  no lugar da latitude/longitude em todas as telas (técnico, administração e aprovador). A coordenada continua gravada.
- `CARIMBO_FOTO`: escreve data/hora e CEP no rodapé da foto do ambiente (nunca coordenadas).
- `GEOCODING_USER_AGENT`: nome do sistema e um e-mail de contato, exigidos pelo Nominatim.

Opcional — **endereço do SINC** (onde ficam os usuários e as permissões), mostrado no aviso da tela "Usuários e permissões":

- `SINC_URL` (padrão `https://sinc.sidim.com.br`).

Opcional — **envio real de e-mail** (desligado por padrão; com ele desligado, os e-mails só aparecem na Caixa de saída,
como antes). O caminho da SIDIM é o **servidor SMTP da própria empresa** (Oracle Cloud Email Delivery), o mesmo que os outros
sistemas usam (decisão D-04).

```bash
EMAIL_REAL=true
SMTP_HOST=smtp.email.<região>.oci.oraclecloud.com
SMTP_PORTA=587
SMTP_USUARIO=<usuário SMTP do OCI; não é um e-mail, costuma começar com ocid1.user...>
SMTP_SENHA=<senha SMTP do OCI; nunca vai para o Git>
EMAIL_REMETENTE=Sidim Sistemas <remetente aprovado no OCI>
EMAIL_REDIRECIONAR_PARA=voce@sidimsistemas.com.br
```

- `EMAIL_REAL` + `SMTP_HOST`: ligam o envio real por SMTP (`src/lib/email.ts`). Usuário e senha ficam só no servidor.
- `SMTP_PORTA=587` usa STARTTLS (é o `EnableSsl: true` das configurações dos outros sistemas). A conexão sobe para TLS antes de enviar
  usuário e senha, e o sistema se recusa a enviá-los a um servidor fora do seu computador que não ofereça TLS. `465` abre a conexão já
  criptografada. Não use `SMTP_SEGURO=true` com a 587.
- `EMAIL_REMETENTE`: **obrigatório no OCI**. O usuário do OCI não é um endereço de e-mail, e o remetente precisa ser um *Approved Sender*
  cadastrado lá. O formato é `Nome de exibição <endereço>`.
- `EMAIL_REDIRECIONAR_PARA`: **trava de teste**. Enquanto estiver definida, todo e-mail vai para este endereço, com o destinatário
  original no assunto (`[TESTE → Nome <email>]`). Remova só quando for enviar de verdade aos clientes.
- O PDF vai em anexo (até 8 MB), há versão só texto, e uma falha de envio nunca desfaz a emissão: aparece como "Falhou" na Caixa de saída.
- `APP_URL` precisa ser o endereço **público** do sistema; com `localhost`, o link do e-mail só abre no mesmo computador.
- As credenciais do SMTP são segredos: ficam só no `.env.local` (ou nas variáveis do servidor de produção), nunca no repositório, no chat
  ou em e-mail.

Gmail e Microsoft 365 também funcionam por SMTP (só para teste). O envio pelo Resend, dos primeiros testes, foi retirado.

Roteiro de teste em `docs/teste-email-real.md`.

Opcional — **busca de coordenadas pelo endereço** (desligada por padrão), no cadastro do estabelecimento:

```bash
BUSCA_COORDENADAS=true
GEOCODING_USER_AGENT=SIDIM-Visitas/1.0 (contato@sidimsistemas.com.br)
```

- `BUSCA_COORDENADAS`: mostra o botão **"Buscar coordenadas pelo endereço"** em Clientes → estabelecimento → Editar. Ele preenche
  latitude e longitude pelo [Nominatim](https://operations.osmfoundation.org/policies/nominatim/); os campos continuam editáveis.
  A busca acerta a rua, não a porta, então a administração confere (há um link "Ver no mapa"). Inclua cidade e UF no endereço.
- Usa o mesmo `GEOCODING_USER_AGENT` e a mesma fila de 1 consulta por segundo da localização por CEP
  (`src/lib/geocodificar.ts`). Roteiro de teste em `docs/teste-busca-coordenadas.md`.

A conversão usa duas APIs gratuitas, sem chave, chamadas só pelo servidor (`src/lib/cep.ts`):
[Nominatim/OpenStreetMap](https://operations.osmfoundation.org/policies/nominatim/) (no máximo 1 consulta por segundo,
com cache) e, quando ele não traz o CEP, o [ViaCEP](https://viacep.com.br) pela rua — nesse caso o CEP aparece como
"aproximado". Falha nas APIs nunca bloqueia o check-in: o CEP é buscado de novo depois. Roteiro de teste em
`docs/teste-localizacao-cep.md`.

Inicie o servidor de desenvolvimento:

```bash
npm run dev
```

Abra http://localhost:3000.

> Se uma tela mostrar o erro "… is not a function" depois de alterar um arquivo, pare o servidor (Ctrl+C) e rode `npm run dev` de novo — às vezes o recarregamento automático fica com uma versão antiga do arquivo. Os dados continuam no banco.

## Acessos de teste

Os usuários são os do SINC de desenvolvimento (banco `plataforma`), com a mesma senha de lá. Não existe perfil "gestor": cada pessoa
tem **papéis**, e os papéis somam **permissões** (`src/lib/permissoes.ts`). O papel **Administrador** do SINC tem todas as permissões,
inclusive as do ReportS. Para testar outros perfis, crie papéis com algumas permissões `reports.*` em **Admin do SINC → Usuários → Papéis**.
Quem tem as duas áreas (Administração e App do Técnico) escolhe uma depois do login e troca por "Trocar de área"; quem não tem
nenhuma permissão do ReportS vê o aviso de que não tem acesso.

**Aprovador (cliente) não tem login.** Ele entra pelo link pessoal enviado no e-mail do relatório. Para testar:
**Administração → Relatórios → Novo relatório** (cliente, **sistema** e período) → emita → **Caixa de saída (teste)** → **"Ver relatório"**.
O cliente precisa ter CNPJ (os que vieram do SINC começam com "CNPJ pendente": preencha em **Clientes → Editar**).

Os dados de exemplo (`npm run db:exemplo`) criam, para os clientes que já existem no SINC de desenvolvimento, um estabelecimento
"Sede" e um contrato por sistema do cliente, com dois aprovadores. Cliente com dois sistemas tem **dois relatórios
por período**, um por contrato.

## Testar no celular

Com o celular na mesma rede Wi-Fi, abra `http://<IP-do-computador>:3000` (o `npm run dev` mostra o endereço "Network").
Câmera e assinatura funcionam; o **GPS só funciona em https** (ou em `localhost`), então o check-in presencial fica bloqueado
nesse endereço — use um treinamento online para testar sem GPS.

## Estrutura

- `docs/regras.md` — regras de negócio implementadas (o que o sistema exige e permite em cada etapa)
- `docs/teste-cronograma.md` — roteiro de teste do cronograma de implantação, no ambiente de teste local
- `docs/teste-presenca.md` — roteiro de teste da presença em autoatendimento (busca e assinatura) e das anotações da visita
- `docs/deploy-cronograma.md` — passo a passo para publicar o cronograma de implantação no servidor (antes, durante, conferência e como voltar)
- `src/lib/cronograma.ts`, `src/lib/repo/cronograma.ts`, `src/app/admin/cronograma/` — cronograma de implantação: prazos por estabelecimento e equipes, com a situação calculada pelas visitas encerradas; aparece na Administração, no check-in do técnico e no relatório ao cliente. Também se cadastra em lote por **planilha do Excel** (`src/lib/importar-cronograma.ts`, `src/lib/planilha-cronograma.ts`), com prévia e perguntas "cadastrar ou alterar" antes de gravar
- `docs/superset.md` — painéis do Superset dentro do ReportS: o que configurar no servidor do Superset, no do ReportS e nas telas
- `src/lib/superset.ts`, `src/lib/repo/paineis.ts`, `src/app/admin/paineis/` — painéis do Superset ao vivo (acesso de convidado ao painel de cada cliente)
- `AGENTS.md` — convenções do código, para quem for programar (pessoas ou agentes de IA)
- `src/proxy.ts` — só confere se há sessão; a área certa (Administração ou App do Técnico) é decidida pelas permissões, na página `/inicio`
- `src/lib/session.ts`, `src/lib/dal.ts`, `src/lib/permissoes.ts` — sessão (JWT em cookie httpOnly com só o id do usuário), verificação de permissão (uma para páginas, outra para ações; lida a cada requisição, sem cache) e catálogo de permissões
- `src/lib/limite-login.ts` — até 10 tentativas de login em 3 minutos por IP (RN-PL-55)
- `src/lib/db.ts` — conexões com os dois bancos (Prisma 7 com o adaptador `pg`); ids da plataforma viram texto na fronteira
- `src/lib/repo/*` — **camada de dados**: usuários, papéis e permissões, sistemas, clientes e participantes (plataforma); estabelecimentos, contratos, aprovadores, temas, CBO, visitas, relatórios e arquivos (reports)
- Participantes: por sistema do cliente, **confirmado pelo ERP** ou **provisório**, com busca por CPF e nome parecido antes de criar (`src/lib/repo/participantes.ts`, `src/lib/similaridade.ts`)
- `src/lib/emissao.tsx`, `src/lib/pdf/` — geração do PDF e envio dos e-mails do relatório
- `src/lib/email.ts` — envio pelo SMTP (ou simulado) e registro de todo e-mail no banco
- `src/app/admin/*` — Administração (cada tela exige a sua permissão)
- `src/app/tecnico/*` — App do Técnico
- `src/app/aprovacao/[token]/*` — página do aprovador (sem login)
- `src/components/*` — componentes de tela (formulários, visita, relatório, shell)
- `prisma/reports/` — schema e migrações do banco do ReportS; `prisma/plataforma/schema.prisma` — estrutura da plataforma, só lida do banco (`npm run db:plataforma:ler`), nunca migrada daqui
- `scripts/` — tarefas de linha de comando (abaixo); `tests/` — testes; `bin/deploy` e `deploy/` — publicação

## Scripts

| Comando | O que faz |
|---|---|
| `npm run db:migrate` | Aplica as migrações do banco `reports` (`db:migrate:dev` cria uma nova em desenvolvimento) |
| `npm run db:plataforma:ler` | Relê a estrutura da plataforma para `prisma/plataforma/schema.prisma` (depois de o SINC mudar uma tabela) |
| `npm run db:plataforma:conferir` | Falha se a estrutura da plataforma mudou e o arquivo não foi relido (roda no deploy, antes do build); a ordem das colunas não conta |
| `npm run permissoes:registrar` | Grava o catálogo `reports.*` na plataforma: inclui, atualiza e inativa o que saiu do código (roda no deploy) |
| `npm run cbo:importar -- "CBO2002 - Ocupacao.csv"` | Importa a tabela CBO oficial (arquivo do site da CBO, mtecbo.gov.br): inclui e atualiza, nunca apaga |
| `npm run ceps:preencher` | Converte em CEP as coordenadas que ficaram pendentes (timer `reports-ceps` no servidor) |
| `npm run cnes:importar` | Importa do CNES os estabelecimentos das prefeituras ainda sem nenhum, deduzindo o município pelo nome do cliente (timer `reports-cnes` no servidor; é o que faz cliente novo do SINC "puxar sozinho") |
| `npm run db:ambiente-teste` | Cria um banco `plataforma` de teste, com dados de exemplo, **só** em PostgreSQL local e vazio (para quem não tem o SINC) |
| `npm run db:exemplo` | Dados de exemplo, só em desenvolvimento e com o banco `reports` vazio |
| `npm test` | Testes (abaixo) |

## Testes

```bash
sudo -u postgres createdb -O reports reports_test     # uma vez
REPORTS_TEST_DATABASE_URL=postgresql://reports:senha-dev@localhost:5432/reports_test npm test
```

Testes com `node:test` (`tests/`): as regras de permissão e, no banco de testes (migrado e esvaziado a cada teste), a visita única em
andamento por técnico, fotos enviadas ao mesmo tempo, o CEP gravado dentro do local, o ciclo do relatório (rascunho, emissão, primeira
decisão vale, visitas travadas) e as verificações do banco. A plataforma de desenvolvimento só é lida. Sem `REPORTS_TEST_DATABASE_URL`,
os testes de banco são pulados.

## Publicação

O ReportS roda no servidor do SINC, atrás do nginx, em `https://reports.sidim.com.br`. **O que está na `main` vai para produção** pelo
`bin/deploy`: `git pull`, `npm ci`, conferência da estrutura da plataforma, build, migrações do banco `reports`, registro das permissões
e reinício do serviço `reports-web`.

Antes, o SINC precisa estar publicado com as Fases 0 a 4 (inclusive a permissão de coluna `customers.ativo` para o usuário `reports`).

Primeira instalação (uma vez, no servidor):

1. Node.js 22 instalado no sistema (`/usr/bin/node`, por exemplo pelo NodeSource).
2. Usuário de banco e banco do ReportS (se o usuário `reports` ainda não existe, ver a Arquitetura do SINC, "Usuário do ReportS no banco
   plataforma"); depois, no SINC, `RAILS_ENV=production bin/rails plataforma:permissoes_reports`:

   ```bash
   sudo -u postgres createdb -O reports reports_production
   ```

3. Crie o usuário de sistema `reports` (sem sudo, só para o ReportS; o SINC roda do mesmo jeito com o `sinc`), uma chave de deploy
   **somente leitura** dele no repositório, clone em `/var/www/reports` e crie o `.env.local` de produção (dono `reports`, modo 600):

   ```bash
   SESSION_SECRET=<aleatório, 32 bytes ou mais>
   APP_URL=https://reports.sidim.com.br
   SINC_URL=https://sinc.sidim.com.br
   REPORTS_DATABASE_URL=postgresql://reports:<senha>@localhost:5432/reports_production
   PLATAFORMA_DATABASE_URL=postgresql://reports:<senha>@localhost:5432/plataforma_production
   ARQUIVOS_DIR=/var/lib/reports/arquivos
   # e-mail (SMTP da SIDIM), localização por CEP e chamados de suporte: ver acima
   ```

   Confira o nome do banco plataforma de produção no `config/database.yml` do SINC.

4. Pasta dos arquivos: `sudo mkdir -p /var/lib/reports/arquivos && sudo chown reports: /var/lib/reports/arquivos && sudo chmod 700 /var/lib/reports/arquivos`.
5. Serviços e nginx: copie `deploy/reports-web.service`, `deploy/reports-ceps.service`, `deploy/reports-ceps.timer`,
   `deploy/reports-cnes.service` e `deploy/reports-cnes.timer` para `/etc/systemd/system/`,
   `sudo systemctl daemon-reload && sudo systemctl enable reports-web reports-ceps.timer reports-cnes.timer`; copie
   `deploy/nginx-reports.conf` para `/etc/nginx/sites-available/reports`, ligue o site e rode `sudo certbot --nginx -d reports.sidim.com.br`.
   O nginx precisa mandar o `X-Real-IP` (o modelo já manda): o limite de tentativas de login depende dele.
   O `bin/deploy` reinicia o serviço com sudo: dê ao usuário `reports` só isso, em `/etc/sudoers.d/reports-deploy` (confira com `visudo -cf`):
   `reports ALL=(root) NOPASSWD: /usr/bin/systemctl restart reports-web, /usr/bin/systemctl status reports-web*`.
6. `bin/deploy`, e depois `npm run cbo:importar -- "<arquivo oficial>"` uma vez.
7. Backup: o banco `reports_production` e a pasta `ARQUIVOS_DIR` precisam entrar no backup do servidor, junto com os bancos do SINC
   (em aberto com a Helena: QA-002 do SINC).

### Publicação automática (GitHub Actions)

O arquivo `.github/workflows/publicar.yml` roda em toda mudança e publica sozinho quando a `main` muda:

1. **Testes** (em toda PR e em todo push na `main`): os mesmos de sempre, num PostgreSQL de teste: `npm test`, lint, tipos e build.
   O banco `plataforma` de teste vem do `npm run db:ambiente-teste`. Falhou, nada é publicado.
2. **Consulta ao servidor** (só na `main`, com a variável `DEPLOY_AUTOMATICO=true`): o GitHub chama `bin/deploy-remoto consultar <commit>` por SSH.
   O servidor compara as migrações novas com as que estão no ar (`scripts/migracoes-perigosas.mjs`).
3. **Sem migração, ou só migração que cria** (tabela, coluna, índice): publica direto (`bin/deploy-remoto publicar <commit>`: o mesmo
   `bin/deploy`, no commit exato, e confere que o `/login` responde depois do reinício).
4. **Migração que apaga ou altera dados** (DROP, DELETE, TRUNCATE, UPDATE, mudar tipo, tornar coluna obrigatória, coluna nova obrigatória
   sem valor padrão, renomear, mexer em migração antiga): a publicação **para e espera aprovação**. A PR ganha um comentário e a Helena
   recebe o aviso do GitHub. Para aprovar: abra a execução em *Actions* e use **Review deployments** → `producao-migracao`.
5. **Backup automático** (`/usr/local/bin/sinc-backup.sh`) antes de qualquer migração, aprovada ou não. Se o backup falhar, nada é publicado.
6. **Aviso**: um comentário na PR diz se foi publicado (e quantas migrações) ou o que falhou. O GitHub também manda e-mail de execução que falhou.

O log da execução no GitHub é **público** (o repositório é público): o servidor só devolve as etapas, o resultado e os nomes das migrações.
O log completo do deploy fica em `~/deploy-ultimo.log` do usuário `reports`.

Não há volta automática. Se uma publicação falhar no meio, o comentário avisa e é preciso conferir o servidor (`systemctl status reports-web`,
`~/deploy-ultimo.log`) antes de seguir. `git revert` na `main` publica a versão anterior pelo mesmo caminho.

**Desligar sem apagar nada:** *Settings → Secrets and variables → Actions → Variables* → `DEPLOY_AUTOMATICO` com qualquer valor diferente
de `true` (ou apague a variável). Os testes continuam rodando. O `bin/deploy` manual continua funcionando e usa a mesma trava
(`~/.reports-deploy.lock`): dois deploys nunca rodam ao mesmo tempo.

**Simular:** *Actions → Testes e publicação → Run workflow* na `main` com "Só simular" marcado: consulta o servidor, mostra o que faria e não publica.

Instalação (uma vez):

1. No GitHub, ambientes `producao` e `producao-migracao` (*Settings → Environments*), os dois com *Deployment branches* só `main`;
   no `producao-migracao`, *Required reviewers* = quem aprova migração. Em **cada** ambiente, os segredos `DEPLOY_SSH_KEY` (chave privada
   só de deploy), `DEPLOY_HOST_KEY` (a linha do `known_hosts` do servidor), `DEPLOY_HOST` e `DEPLOY_USER` (`reports`).
2. No servidor, no `~reports/.ssh/authorized_keys`, a chave pública de deploy **travada** num único comando (sem terminal, sem túnel):

   ```text
   command="/var/www/reports/bin/deploy-remoto",restrict ssh-ed25519 AAAA... deploy-github
   ```

3. Permissão para o backup, em `/etc/sudoers.d/reports-deploy` (confira com `visudo -cf`), além das duas linhas do `systemctl`:
   `reports ALL=(root) NOPASSWD: /usr/local/bin/sinc-backup.sh`.
4. Por último, a variável `DEPLOY_AUTOMATICO=true` (*Settings → Secrets and variables → Actions → Variables*).

Quem consegue escrever na `main` passa a publicar em produção: proteja a `main` (exigir PR) e mantenha poucas pessoas com permissão de escrita.

## Plataforma SIDIM (SINC + ReportS)

Decisão de 29/10/2026: o ReportS e o SINC passam a ser dois serviços de um mesmo produto, apoiados numa base comum (banco `plataforma`, no mesmo PostgreSQL). O plano completo (24 decisões, fases 0 a 5, regras RN-PL) está no documento "Plataforma SIDIM — Unificação SINC + ReportS" da Helena; o resumo para o ReportS:

- **Sai** o plano anterior (Supabase, Vercel, Resend). **Entram** o servidor do SINC (https em `reports.sidim.com.br`), o banco `reports`, a base `plataforma` (só o SINC cria e altera tabelas lá), o disco do servidor para fotos, assinaturas e PDFs, e o SMTP da SIDIM para e-mails.
- Sistemas (SERP, SCA, SE, Saúde), clientes, participantes e usuários da SIDIM passam a ter **uma fonte só**, na plataforma. O ReportS deixa de ter cadastro próprio de usuários e de clientes; o perfil "gestor" vira permissões.
- O ReportS adaptou o protótipo **em memória** enquanto o SINC fazia as Fases 0 a 3 e passou a usar banco na Fase 4 (30/10/2026).
- **Biblioteca de banco: Prisma 7.x**, como o plano sugere: um schema do Prisma por banco, `reports` com migrações próprias e `plataforma` só por introspecção (o ReportS nunca altera a estrutura dela). Detalhes no `MELHORIAS.md`.

Andamento do ReportS (detalhes no `MELHORIAS.md`): **Fases 0 a 3** feitas em memória; **Fase 4** feita em 30/10/2026: os dois bancos,
login no cadastro único com limite de tentativas e "Esqueci minha senha" no SINC, catálogo de permissões registrado na plataforma,
arquivos em disco, e-mails registrados, CBO oficial por script, tarefa dos CEPs, testes e publicação (`bin/deploy`). Os chamados de
suporte já são filtrados pelo sistema do contrato (Fase 2). A **Fase 5** (junção de participantes) vem depois.

## Próximos passos

1. ~~Publicar no servidor, importar a CBO oficial e testar no celular~~ — feito em 30/10/2026.
2. Cópia do backup fora do servidor: o banco `reports` e a pasta de arquivos já entram na rotina noturna do servidor (ADR-036 do SINC), mas
   a cópia automática fora dele e o ensaio periódico de restauração seguem em aberto (QA-002 do SINC).
3. Envio real de e-mail pelo SMTP da SIDIM: implementado e testado com o serviço real; falta o SPF/DKIM do remetente e tirar a trava
   `EMAIL_REDIRECIONAR_PARA` quando for enviar aos clientes.
4. Chamados por sistema em produção: reimportar o fluxo do n8n atualizado (`docs/n8n-resumo-chamados.json`) e conferir se o "Nome no Fortics"
   de cada sistema no SINC é igual ao valor que o Fortics grava em `sistema`.
5. Fase 5: junção de participantes (provisório com confirmado).
6. Contrato e relatório quando o cliente tem dois tenants do mesmo sistema (QA-043 do SINC, decidida em 30/10/2026: pode): hoje cada contrato
   mostra o mesmo número de chamados do cliente naquele sistema; falta decidir se o contrato é por cliente ou por tenant.

## Chamados de suporte no relatório

Todo relatório mostra quantos chamados de suporte o cliente **abriu e teve fechados** no período, a partir dos
atendimentos do Fortics que o n8n da SIDIM já guarda (tabela `atendimentos`). É **sempre ativo**: não há como desligar.

- **Conexão com o n8n (na tela, sem variável de ambiente e **sem chave**):** Administração → **Configurações** → "Chamados de suporte (n8n)". Informe o endereço do webhook de produção e clique em **Salvar e testar**. O endereço é a única proteção do webhook (o fluxo não exige credencial): use um *path* longo e aleatório no nó Webhook, não divulgue o endereço e, se puder, restrinja o acesso por rede. Quem tem `reports.relatorios.gerenciar` acessa a tela. Em produção o endereço precisa ser `https://`.
- O fluxo do n8n está em `docs/n8n-resumo-chamados.json` (importar no n8n) e o passo a passo em `docs/n8n-resumo-chamados.md`.
- **Nada a preencher por cliente:** o relatório busca os chamados pelo **nome do cliente no SINC**, que já vem do cadastro. Só se o Fortics grava o cliente com outro nome no campo Cliente / Município dos atendimentos, cadastre-o em Clientes → editar → **"Outros nomes nos atendimentos"** (até 10, um por linha; a comparação ignora acentos, maiúsculas e espaços extras). A Administração vê, no rascunho, por quais nomes os chamados foram buscados.
- Os números são buscados na emissão e **congelados na versão**: PDF, página do aprovador e versões antigas mostram sempre o mesmo número.
- Só o servidor chama o n8n. Se o n8n falhar, o relatório é emitido com "Dados de suporte indisponíveis". Enquanto a conexão não estiver configurada, o bloco não aparece para o cliente (nem no PDF); a Administração vê o aviso no rascunho.
- **Painel nos dois tipos de relatório:** atendimentos, espera média, atendimento médio, tempo total dedicado e contagem por tabulação. Sai no relatório, na página do aprovador e na capa do PDF.
- **Sintético ou analítico, por contrato** (Administração → Clientes → contrato): o analítico acrescenta ao PDF a **lista de todos os atendimentos** (data e horário, tempo, solicitante, técnico, assunto e tabulação, sem protocolo). Padrão: sintético. A página do aprovador mostra só o painel; a Administração vê a lista completa no rascunho.
- O solicitante (`nome_usuario`) e o tempo de atendimento (`tma_min`, da tabela `historico_atendimentos_geral`) vêm do fluxo do n8n atualizado (`docs/n8n-resumo-chamados.json`; detalhes em `docs/n8n-resumo-chamados.md`). Atendimento sem TMA no histórico mostra "—" e fica fora do atendimento médio e do tempo total; relatórios emitidos antes de 06/11/2026 não mudam.
- **Por sistema:** se o sistema do contrato tem **"Nome no Fortics"** cadastrado (no SINC, em Configurações > Sistemas), o pedido ao n8n leva `sistema` e só entram os chamados desse sistema. Sem esse nome, entram todos os do cliente e a Administração vê um aviso. O fluxo do n8n precisa estar na versão com o parâmetro `sistema`.
- **Mês sem visitas:** o relatório sai assim mesmo, só com os chamados e o cronograma.

## Painéis do Superset (opcional)

A tela **Administração → Painéis** abre os painéis do Superset (evidências, consultas…) **ao vivo**. Cada cliente tem o próprio painel de
cada tipo no Superset. O Superset fica em outro servidor: o ReportS entra nele com um usuário de serviço e pede um acesso de convidado ao
painel do cliente escolhido. O passo a passo completo (servidor do Superset, servidor do ReportS e telas) está em **`docs/superset.md`**.

```bash
SUPERSET_URL=https://<endereço do Superset>
SUPERSET_USUARIO=reports
SUPERSET_SENHA=<senha do usuário reports no Superset>
```

- Sem as três variáveis, nada muda: as telas só avisam o que falta.
- Tipos de painel: Configurações → **Painéis do Superset** (só o nome: Evidências, Consultas…), com **Testar conexão**.
- Clientes: **Painéis do Superset** (Clientes → Editar), o id de embed do painel de cada tipo daquele cliente. Um id serve a um cliente só.
- Quem vê: a permissão `reports.paineis.ver`.
- Ainda não entra no relatório: a imagem do painel do mês no PDF é o próximo passo.

## WhatsApp e cópia interna dos e-mails (opcional)

O relatório pode ir também pelo **WhatsApp** aos aprovadores que têm celular no cadastro (o mesmo link de aprovação do e-mail e o PDF),
e a equipe da SIDIM recebe **avisos** quando um relatório é enviado, aprovado ou tem ajuste pedido: por e-mail (**cópia interna**, um
e-mail próprio, sem o link de aprovação do cliente) e no WhatsApp (números ou grupos). O envio é pela **Evolution API**:

```bash
EVOLUTION_URL=https://<endereço da Evolution API>
EVOLUTION_INSTANCIA=<nome da instância>
EVOLUTION_CHAVE=<apikey; só no servidor>
EVOLUTION_VERSAO=2                       # 1 só para a Evolution API 1.x
WHATSAPP_REDIRECIONAR_PARA=31999999999   # opcional: trava de teste, toda mensagem vai para este número
```

- Sem as três primeiras, nada sai pelo WhatsApp: as mensagens ficam só registradas na **Caixa de saída → WhatsApp**.
- Configurações → **WhatsApp (Evolution API)**: os destinos dos avisos (celular com DDD ou um grupo, escolhido pelo nome), **Enviar teste**.
- Configurações → **E-mails do ReportS**: a **cópia interna** (administrativo, financeiro, gestor) e o endereço que recebe as **respostas
  dos clientes** (responder para).
- Aprovadores → **Celular (opcional)**: quem tem recebe também pelo WhatsApp. Na janela de envio, a opção vem marcada e dá para desmarcar.
- Regras completas em `docs/regras.md`, "Avisos à equipe, cópia interna e respostas dos clientes".

