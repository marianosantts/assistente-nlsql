# Assistente NL-SQL

Aplicação acadêmica full-stack do Projeto Integrador II (IFS). O usuário faz uma pergunta em português, a API usa Gemini para propor um `SELECT`, valida a consulta e a executa em um banco SQLite local. Resultados, histórico, avaliações e consultas favoritas são apresentados pela interface web.

## Arquitetura

- **Frontend:** Next.js App Router, React, TypeScript e Chakra UI (`frontend/`).
- **Backend:** Node.js, Express e TypeScript (`backend/`).
- **Persistência:** SQLite local usando `better-sqlite3`; o banco e suas tabelas são inicializados pelo backend.
- **Geração de SQL:** Google Gemini API (`gemini-2.5-flash`), configurada com `GEMINI_API_KEY`.
- **Portas locais:** frontend `3000`; backend `3001`.

## Requisitos

- Node.js 20 ou superior e npm.
- Chave da API do Google Gemini para gerar consultas em linguagem natural.

## Instalação e execução local

### 1. Configurar e iniciar o backend

No PowerShell, a partir da raiz:

```powershell
cd backend
npm ci
Copy-Item .env.example .env
```

Edite `backend/.env` e informe sua chave do Google AI Studio:

```dotenv
GEMINI_API_KEY=sua_chave_da_api_gemini
PORT=3001
DATABASE_PATH=./data/assistente-nlsql.db
```

Inicie a API:

```powershell
npm run dev
```

O SQLite é criado em `backend/data/assistente-nlsql.db` por padrão. Na primeira execução, o backend cria as tabelas e insere registros de exemplo nas tabelas corporativas. Mantenha esse terminal aberto.

### 2. Configurar e iniciar o frontend

Em outro terminal, na raiz do projeto:

```powershell
cd frontend
npm ci
Copy-Item .env.example .env.local
```

O valor padrão de `NEXT_PUBLIC_API_URL` em `frontend/.env.local` é `http://localhost:3001`. Inicie o Next.js:

```powershell
npm run dev
```

Acesse `http://localhost:3000`.

### 3. Executar testes, typecheck e builds

Em `backend/`:

```powershell
npm test
npm run typecheck
npm run build
```

Em `frontend/`:

```powershell
npm test
npm run typecheck
npm run build
```

Para executar em modo de produção local, rode `npm run build` e `npm start` em cada pasta, mantendo o backend disponível antes do frontend.

## Como testar os 4 perfis de acesso no MVP

O login não autentica credenciais no servidor. A senha é apenas uma validação demonstrativa no navegador: informe uma senha com pelo menos quatro caracteres. Nenhuma senha específica é exigida ou comparada.

1. **Administrador — Mariano N. Santos:** informe um e-mail válido que contenha `mariano` (por exemplo, `mariano.santos@empresa.com.br`) e qualquer senha demonstrativa com pelo menos quatro caracteres.
2. **Gestor — João Victor:** informe um e-mail válido que contenha `joao` ou `joaovictor` (por exemplo, `joao.victor@empresa.com.br`) e uma senha demonstrativa com pelo menos quatro caracteres.
3. **Usuário comum — por exemplo, Raylla:** informe qualquer outro e-mail válido (por exemplo, `raylla@gmail.com`) e uma senha demonstrativa com pelo menos quatro caracteres. O nome é obtido do prefixo do e-mail e formatado para exibição.
4. **Visitante:** selecione **“Testar Modo Demonstração (Visitante • 5 perguntas)”**. Não é necessário preencher e-mail ou senha; a sessão limita a cinco perguntas no navegador.

Os perfis controlam a apresentação de áreas e ações na interface. **Não são autenticação nem autorização RBAC no backend.** Um cliente pode chamar as rotas da API diretamente. O identificador enviado em `x-usuario-nome` é informativo, não verificado; histórico e favoritas também não são isolados por usuário.

## Funcionalidades e persistência

- Consultas analíticas são somente leitura: o backend aceita `SELECT`, valida tabelas e colunas, bloqueia escrita, DDL, comentários e múltiplas instruções, aplica limite de linhas e protege a coluna sensível `nr_cpf` com mascaramento/bloqueio de expressões derivadas.
- Perguntas ambíguas conhecidas podem solicitar esclarecimento antes de gerar SQL. A consulta só é enviada após a confirmação.
- O histórico de consultas, avaliações (`Útil` / `Não útil` e comentário) e favoritas são gravados no SQLite. O histórico é listado como registro de auditoria e não oferece edição ou exclusão pela interface.
- Favoritas têm operações de listar, criar, renomear e excluir no SQLite. No MVP, são compartilhadas globalmente pela instância do banco, não por conta de usuário.
- A tela **Conexões e Esquema** carrega nomes de tabelas, colunas, tipos e chaves diretamente do catálogo do SQLite via `GET /api/schema`. Parâmetros de conexão apresentados em outra área são valores de referência, não uma tela de configuração dinâmica.
- Auditoria e gráficos de resultados usam registros retornados pela API/consulta. Sugestões de perguntas, termos iniciais do glossário e matriz visual de perfis são conteúdo de demonstração da interface, não dados de negócio persistidos nem regras de autorização no servidor.
- Exportações CSV, JSON, XLSX e PDF usam os dados recebidos pela aplicação; não há contagens ou resultados fictícios usados como substitutos da API.
- Datas de histórico são armazenadas pelo SQLite em UTC e exibidas no frontend em `pt-BR`, no fuso `America/Sao_Paulo`.

## Rotas reais do backend

As rotas implementadas usam os nomes abaixo (não existe alias `/api/query`):

- `GET /api/health` — estado da API.
- `GET /api/schema` — tabelas, colunas, tipos e referências lidos do SQLite.
- `GET /api/openapi.json` — contrato OpenAPI.
- `POST /api/consultar` — gera e executa consulta a partir de uma pergunta.
- `POST /api/consultar/sql` — valida e executa SQL manual somente leitura.
- `GET /api/historico` — lista até 1.000 consultas dos últimos 90 dias.
- `POST /api/historico/:id/avaliacao` — cria ou atualiza avaliação.
- `GET /api/favoritas` — lista favoritas.
- `POST /api/favoritas` — cria favorita.
- `PUT /api/favoritas/:id` — renomeia favorita.
- `DELETE /api/favoritas/:id` — exclui favorita.

O backend não oferece endpoint de CRUD para histórico nem `/api/query`; a interface usa `POST /api/consultar`. A conexão e o esquema usam `/api/health` e `/api/schema`, respectivamente.

## Escopo e limitações

- Login, senha e perfis são locais e demonstrativos; não há autenticação corporativa, gerenciamento de contas ou RBAC no servidor.
- A cota de cinco consultas do Visitante é controlada pelo armazenamento da sessão do navegador, não pelo backend.
- Histórico e favoritas não são particionados por usuário; favoritas não são compartilhadas mediante um mecanismo de autorização.
- Glossário inicial e matriz visual de perfis são referências mantidas na interface; não há CRUD persistente do glossário nem aplicação da matriz pelo backend.
- A pergunta é enviada ao provedor Google Gemini para geração da consulta. Sem `GEMINI_API_KEY`, consultas NL não podem ser geradas; a validação e execução SQL manual continuam sujeitas aos controles de leitura do backend.
- O aceite de consentimento é registrado localmente no navegador e não constitui processo de conformidade LGPD completo.
- O arquivo completo de requisitos com 100 itens não está presente no workspace; portanto, este projeto não declara conformidade integral com requisitos fora do escopo descrito.

## Segurança, segredos e Git

- Configure segredos apenas em `backend/.env`; não inclua chaves no código ou em commits.
- `.env.example` contém somente nomes/valores ilustrativos e deve permanecer versionado.
- O `.gitignore` exclui arquivos `.env`, bancos SQLite locais e seus arquivos auxiliares, `node_modules/`, `.next/`, `dist/` e arquivos de build TypeScript.
- O banco local contém dados de demonstração e histórico da execução local. Não o publique nem o use para armazenar dados pessoais reais.
- O backup local é manual: em `backend/`, execute `npm run backup`. Os backups ficam dentro de `backend/data/`, também ignorado pelo Git.
