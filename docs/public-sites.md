# Sites publicos Vimob

## Objetivo

Os sites publicos nao devem consultar Supabase diretamente no navegador. O fluxo novo e:

Visitante -> Next.js web -> Vimob API Go -> Supabase

Isso permite cache no servidor, contrato publico controlado e uma tela de fallback quando a API ou o banco estiverem instaveis.

## Rotas publicas

- `/` em dominio proprio cadastrado no site.
- `/imoveis`
- `/imoveis/[codigo]`
- `/imovel/[code]`
- `/sobre`
- `/contato`
- `/favoritos`
- `/sites/[slug]` para publicacao por subdominio/slug dentro do dominio principal.

## Contrato usado no backend

- `GET /v1/public/site/resolve?domain=...`
- `GET /v1/public/site/data?organization_id=...&endpoint=home`
- `GET /v1/public/site/data?organization_id=...&endpoint=properties`
- `GET /v1/public/site/data?organization_id=...&endpoint=property&property_code=...`
- `GET /v1/public/site/menu-items?organization_id=...`
- `GET /v1/public/site/search-filters?organization_id=...`
- `POST /v1/public/site/contact`
- `POST /v1/public/tracking/events`

## Logos

O campo `logo_url` continua sendo a logo do cabecalho. O rodape usa
`footer_logo_url` quando preenchido e volta a usar `logo_url` quando o campo
esta vazio. O editor em **Configuracoes > Site > Geral > Identidade do site**
permite enviar, trocar e remover a imagem do rodape separadamente. O salvamento
so e confirmado apos nova leitura da configuracao pela API.

O editor permite trocar ou desvincular a logo do topo, a logo do rodapé, o
favicon, a capa, a foto das páginas internas e a foto da equipe. Desvincular
limpa o campo na configuração. O arquivo original permanece no armazenamento.
Novos envios aceitam PNG, JPEG, WebP e GIF de até 10 MiB. O favicon também aceita
ICO, com limite de 1 MiB. Os SVGs já cadastrados podem continuar como imagens
diretas. O proxy de favicon no domínio próprio entrega apenas arquivos raster
ou ICO do armazenamento da organização.

A migracao `20260925161307_add_public_site_footer_logo.sql` deve ser aplicada
antes de publicar a API Go atualizada: as consultas administrativas selecionam
a nova coluna explicitamente. A migracao tambem atualiza o RPC legado
`resolve_site_domain`, que monta o JSON do site campo a campo.

## Deploy e DNS

1. O dominio do cliente deve apontar para o deploy do Next.js web, nao para Supabase.
2. A API Go deve estar publica ou acessivel pelo servidor web.
3. Configure `VIMOB_API_URL` no servidor Next para o endereco interno/publico da API.
4. Configure `NEXT_PUBLIC_VIMOB_API_URL` para o endereco publico da API usado por contato e tracking no navegador.
5. Cadastre o domínio e o slug em **Configurações > Site**, ative o site e confirme a posse do domínio pelo botão **Verificar agora**.
6. Publique imoveis com `published_on_site = true` e `status = 'active'`.

## Publicacao com Cloudflare

O modelo recomendado para dominios de clientes e usar um Cloudflare Worker como proxy na frente do app novo.

Fluxo:

Visitante -> Cloudflare Worker -> `app.vimobcrm.com.br` -> Vimob API Go -> Supabase

### House 92 (25/09/2026)

`www.house92.com.br/*` usa o Worker `small-silence-f944`. No deploy observado,
`X-Forwarded-Host` nao chega a rota inicial do Next; por isso esse Worker
encaminha as paginas publicas para `/sites/house92` no app. Ele nao encaminha
cookies ou `Authorization` e atende verificacao de dominio, `robots.txt`,
`sitemap.xml` e favicon no proprio Worker. Os links internos ainda podem mostrar
`/sites/house92` na barra de enderecos. Nao substituir esse Worker pelo exemplo
generico antes de corrigir e validar o host original no proxy do app.

O dominio raiz redireciona para `https://www.house92.com.br` por regras 301 de
HTTP e HTTPS, preservando caminho e consulta. Seus registros A/AAAA usam
enderecos reservados apenas para manter o proxy Cloudflare ativo; MX e demais
registros de e-mail continuam independentes. A API precisa manter
`https://www.house92.com.br` em `API_CORS_ALLOWED_ORIGINS` para contato,
favoritos e tracking no navegador.

O Worker nao deve consultar `/v1/public/site/resolve` antes de renderizar. Essa decisao fica com o Next.js, que recebe o dominio original em `X-Forwarded-Host`. Assim evitamos falso `site nao encontrado` quando a API oscila por alguns segundos.

Regras do Worker:

- Enviar todas as requisicoes para `https://app.vimobcrm.com.br`.
- Preservar o dominio do cliente com `X-Forwarded-Host`.
- Responder `/.well-known/vimob-domain-verification` com o token exclusivo gerado para o site.
- Encaminhar HTML de `GET`/`HEAD` com `Cache-Control: no-store`, pois o documento
  transporta a configuracao corrente de consentimento e integracoes.
- Nao cachear formularios, tracking, contatos ou qualquer chamada `POST`.

Para testar, use sempre o dominio real configurado na rota do Cloudflare. O endereco `.workers.dev` nao representa o dominio do cliente e pode nao carregar o site correto.

O codigo base do Worker fica em `deploy/cloudflare-public-site-worker.js` e tambem aparece pronto para copiar dentro da configuracao de site do CRM.
Workers ja publicados nao recebem essa alteracao automaticamente: republique o
codigo gerado em cada dominio durante o rollout e confirme o header
`Cache-Control: no-store` no HTML real.

## Verificacao do dominio

O resolvedor público Go exige correspondência exata para um domínio próprio
verificado. Um domínio pendente fica fora da resolução, mesmo que seu
prefixo coincida com o slug de outro site. A consulta por slug continua
disponível e retorna `custom_domain` nulo enquanto o desafio estiver pendente.

Quando o domínio muda, a API limpa a confirmação anterior e gera um novo
desafio. O painel fornece um Worker que responde ao caminho
`/.well-known/vimob-domain-verification`. A verificação em
`POST /v1/site/domain/verify` exige o módulo Site e a permissão
`settings_site`. A API conclui a confirmação quando o valor da resposta
HTTPS confere e a organização, o domínio e a geração do desafio ainda são
os mesmos no momento da gravação. Uma tentativa obsoleta recebe HTTP 409.

Para publicar, o site precisa de um endereço Vimob válido ou de um domínio
próprio já verificado. Na troca de domínio de um site ativo, mantenha um
endereço Vimob válido para servir o site enquanto a verificação está pendente.
Workers legados que reescrevem o caminho para `/sites/[slug]` dependem desse
endereço Vimob mesmo quando o domínio próprio está verificado.

A verificação filtra endereços privados, loopback e link-local e bloqueia
redirecionamentos. O desafio é publicado no domínio configurado para provar
seu controle. O resolvedor público expõe apenas a configuração do site
consumida por Web e Workers. Credenciais, o desafio de posse e os horários
internos de criação e verificação ficam fora desse contrato.

## Isolamento das tags dos sites

As tags externas dos sites só são executadas na origem HTTPS exata do domínio
próprio verificado. O navegador confere a origem real, inclusive quando o
proxy do cliente usa `/sites/[slug]` para obter a página. Links públicos no
domínio do CRM continuam disponíveis com as métricas internas do site.

GTM e HTML de `head_scripts` e `body_scripts` também exigem que o serviço Web
receba `VIMOB_PUBLIC_SITE_SCRIPT_HOSTS` em runtime. A variável é opcional,
vazia por padrão e aceita nomes de hosts exatos separados por vírgula. A
configuração gravada no CRM é preservada quando a execução fica suspensa.

Inclua um domínio nessa lista após confirmar que o ingresso serve somente o
site público. A verificação de titularidade do domínio não atesta essa
separação. Confira que o proxy recusa login, rotas autenticadas e endpoints
privados do CRM no domínio do cliente e que não encaminha cookies de sessão.

## Transição das rotas legadas

- O CRM usa `POST /v1/site/domain/verify`. O Next.js, o cliente público e
  as Edge Functions ativas `get-worker-config` e `public-site-ssr` usam
  `GET /v1/public/site/resolve`. Workers que encaminham páginas pelo slug
  continuam usando `/sites/[slug]`.
- `verify-domain-dns` e `resolve-site-domain` estão marcadas como
  `RETIRED/NOT_ROUTABLE` no [manifesto Edge](../supabase/functions/production-manifest.json).
  Quando executadas isoladamente, as fontes aposentadas retornam HTTP 410.
  O roteador self-hosted deixa de encaminhar essas rotas. No Supabase
  hospedado, confira também as funções instaladas e retire as versões
  antigas após a migração dos consumidores.
  A migração de banco retira o acesso de clientes à tabela
  `organization_sites` e ao RPC antigo `resolve_site_domain(text)`.
  Chamadas internas autorizadas ao banco continuam disponíveis.

Antes da publicação, confira tráfego recente dos dois slugs e do RPC em
cada gateway implantado. Um integrador externo identificado deve migrar
para a API Go antes da aposentadoria dessa rota no ambiente. Em
homologação, valide dois sites sintéticos com o candidato Go e seu
consumidor. Cubra domínio verificado, pendente, slug coincidente, permissão
de Site e tentativa obsoleta. Em seguida, confirme a migração, a recusa
das rotas legadas no gateway efetivo e a continuidade de renderização,
tracking e configuração de Workers. Em incidente, mantenha os domínios
já verificados servidos pelo fluxo seguro e suspenda novas verificações
enquanto a versão candidata é corrigida. Preserve os desafios atuais
até haver evidência para decidir uma rotação em separado.

### Validação local do P02

- O teste Go de Sites usa dois tenants sintéticos. Ele cobre a recusa ao
  usuário sem permissão de Site, a resolução por domínio e slug, a troca
  A → B → A durante a leitura do desafio e o erro real de gravação. O
  teste simula a resposta HTTPS e consulta o banco para confirmar o
  estado final. A conexão usa `VIMOB_SITE_DOMAIN_TEST_DATABASE_URL` e
  exige a marca `vimob_site_domain_test_fixture` no banco descartável.
- O [teste pgTAP](../supabase/tests/site_domain_canonical_access.test.sql)
  verifica a recusa da tabela e do RPC para `anon` e `authenticated`, a
  continuidade do acesso de `service_role` e o tracking anônimo de site
  ativo. A suíte Edge valida os stubs, o roteador e os consumidores
  `get-worker-config` e `public-site-ssr`.

Em 1 de dezembro de 2026, os dois testes Go do P02, as 8 asserções
pgTAP e os 12 testes Edge passaram. A suíte Go de integrações e o gate
do manifesto Edge também passaram. A validação de banco usou PostgreSQL
18.6 em memória. O canário da versão em homologação e a publicação
seguem pendentes.

## Resiliência

A consulta que confirma a publicação e o domínio usa `revalidate: 0`. Em caso
de falha, a página mostra indisponibilidade temporária. Uma resposta anterior
não autoriza a renderização, porque o site pode ter sido retirado do ar ou
mudado de domínio.

Após confirmar que o site está no ar, menu, filtros e catálogo seguem com
revalidação de 60 segundos e podem usar o último conteúdo válido em memória
por até 24 horas. O HTML configurável, `robots.txt` e `sitemap.xml` revalidam o
estado de publicação sem cache de borda. Durante manutenção, a página mostra
a mensagem configurada e `robots.txt` e `sitemap.xml` respondem com 503. O
catálogo público fica indisponível. Formulários já abertos ainda podem ser
enviados enquanto o site continuar ativo, inclusive durante manutenção.

## Tema Editorial

O Editorial usa Instrument Serif (normal e itálico), Inter e JetBrains Mono.
As fontes WOFF2 vêm do catálogo Google Fonts e são empacotadas com a Web. As
[licenças OFL](../components/features/public-site/editorial/fonts/) acompanham
os arquivos. A configuração de tema no Vimob seleciona o Editorial. Tipografia
e tamanhos fazem parte do tema.
