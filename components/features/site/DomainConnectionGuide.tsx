'use client'

import type { ReactNode } from 'react'
import { toast } from 'sonner'

import type { OrganizationSite } from '@/lib/api/site'
import { getCloudflareSetupInstructions } from '@/lib/site/cloudflare-worker'
import { cn } from '@/lib/utils'

import { DnsVerificationStatus } from './DnsVerificationStatus'
import { B, B_SM, Badge, Section, SS, Svg, TextField } from './editor/site-editor-ui'

type DomainConnectionGuideProps = {
  site: OrganizationSite
  domain: string
  canManage: boolean
  workerCode: string
  onDomainChange: (domain: string) => void
  onBack: () => void
}

/** White note inside a section, same surface as the rows of the site settings page. */
const NOTE = cn(SS, 'rounded-[6px] bg-white px-[11px] py-[10px] leading-[1.45] dark:bg-white/[.06]')

function normalizeDomainInput(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .split(':')[0]
    .replace(/\s+/g, '')
}

function CopyIcon() {
  return <Svg size={13}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></Svg>
}

function GuideStep({ number, title, description, children }: Readonly<{ number: number; title: string; description: string; children?: ReactNode }>) {
  return (
    <Section icon={<span className="text-[12px]">{number}</span>} title={title} sub={description}>
      {children}
    </Section>
  )
}

export function DomainConnectionGuide({
  site,
  domain,
  canManage,
  workerCode,
  onDomainChange,
  onBack,
}: DomainConnectionGuideProps) {
  const persistedDomain = site.custom_domain?.trim() || ''
  const normalizedDomain = domain.trim().toLowerCase()
  const domainSaved = Boolean(normalizedDomain) && normalizedDomain === persistedDomain
  const connected = site.domain_verified && domainSaved
  const instructions = domainSaved
    ? getCloudflareSetupInstructions(normalizedDomain, workerCode)
    : ''

  const copyText = async (value: string, successMessage: string) => {
    await navigator.clipboard.writeText(value)
    toast.success(successMessage)
  }

  return (
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-wrap items-center gap-[10px]">
        <button type="button" className={cn(B, 'w-[34px] px-0')} onClick={onBack} aria-label="Voltar ao painel geral" title="Voltar">
          <Svg size={15}><path d="M19 12H5M11 6l-6 6 6 6" /></Svg>
        </button>
        <div className="min-w-0 flex-[1_1_240px]">
          <h2 className="m-0 text-[13px] font-normal">Conecte seu domínio à Vimob</h2>
          <p className={SS}>O Cloudflare mantém SSL, cache e disponibilidade enquanto a Vimob entrega o site.</p>
        </div>
        {instructions ? (
          <button type="button" className={B} onClick={() => copyText(instructions, 'Instruções copiadas.')}>
            <CopyIcon />
            Copiar instruções
          </button>
        ) : null}
      </div>

      <Section
        icon={<Svg><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Svg>}
        title="Seu domínio"
        sub="Informe somente o domínio, sem https:// ou caminhos."
        actions={
          <Badge tone={connected ? 'ok' : domainSaved ? 'g' : 'o'}>
            {connected ? 'Conectado' : domainSaved ? 'Salvo' : 'Salve para continuar'}
          </Badge>
        }
      >
        <TextField
          label="Domínio próprio"
          value={domain}
          placeholder="www.suaimobiliaria.com.br"
          inputMode="url"
          disabled={!canManage}
          onChange={(value) => onDomainChange(normalizeDomainInput(value))}
        />
        {!domainSaved && normalizedDomain ? (
          <p className={cn(SS, '!text-[#b3330f] dark:!text-[#ff8a73]')}>
            Clique em “Salvar alterações” no topo antes de copiar o Worker. Ao salvar um novo domínio, a Vimob gera um token exclusivo de verificação.
          </p>
        ) : null}
      </Section>

      <GuideStep
        number={1}
        title="Crie ou acesse sua conta no Cloudflare"
        description="O plano gratuito é suficiente para conectar e proteger o domínio."
      >
        <a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noopener noreferrer" className={cn(B_SM, 'self-start')}>
          Abrir Cloudflare
          <Svg size={12}><path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" /></Svg>
        </a>
      </GuideStep>

      <GuideStep
        number={2}
        title="Adicione o domínio e atualize os nameservers"
        description={
          domainSaved
            ? `Adicione ao Cloudflare a zona raiz correspondente a ${normalizedDomain} e troque os nameservers no registrador onde o domínio foi comprado.`
            : 'Salve o domínio no Vimob para ver as instruções com o endereço correto.'
        }
      >
        <p className={NOTE}>
          O Cloudflare mostrará dois nameservers. Copie os dois exatamente como aparecem e substitua os atuais no seu registrador. A propagação pode levar algumas horas.
        </p>
      </GuideStep>

      <GuideStep
        number={3}
        title="Crie e publique o Worker"
        description="No Cloudflare, abra Workers & Pages, crie um Worker e substitua todo o código do editor."
      >
        {domainSaved ? (
          <>
            <div className="max-h-[320px] overflow-auto rounded-[6px] bg-white px-[11px] py-[10px] font-mono text-[11px] leading-[1.6] text-[#454545] dark:bg-white/[.06] dark:text-[var(--app-text-secondary)]">
              <pre className="m-0"><code>{workerCode}</code></pre>
            </div>
            <button type="button" className={cn(B_SM, 'self-start')} onClick={() => copyText(workerCode, 'Código do Worker copiado.')}>
              <CopyIcon />
              Copiar código
            </button>
          </>
        ) : (
          <p className={NOTE}>O código será liberado depois que o domínio for salvo.</p>
        )}
      </GuideStep>

      <GuideStep
        number={4}
        title="Adicione a rota do domínio"
        description={
          domainSaved
            ? `Em Settings > Domains & Routes, conecte a rota ${normalizedDomain}/* ao Worker publicado.`
            : 'Depois de salvar o domínio, a rota exata aparecerá aqui.'
        }
      />

      <GuideStep
        number={5}
        title="Verifique a conexão"
        description="A Vimob procura o token exclusivo servido pelo Worker. Nenhum IP fixo ou segredo do Cloudflare é solicitado."
      >
        {domainSaved ? (
          <DnsVerificationStatus
            domain={normalizedDomain}
            isVerified={site.domain_verified}
            verifiedAt={site.domain_verified_at}
          />
        ) : (
          <p className={NOTE}>Salve o domínio para liberar a verificação.</p>
        )}
      </GuideStep>
    </div>
  )
}
