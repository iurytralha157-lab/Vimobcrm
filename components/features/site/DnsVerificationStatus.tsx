import { useState } from "react";

import { useVerifyDomain } from "@/hooks/use-verify-domain";
import { cn } from "@/lib/utils";

import { B_SM, Badge, SS } from "./editor/site-editor-ui";

interface DnsVerificationStatusProps {
  domain: string;
  isVerified: boolean;
  verifiedAt?: string | null;
  onVerified?: () => void;
}

const LINK = "text-[#b3330f] underline dark:text-[#ff8a73]";

export function DnsVerificationStatus({
  domain,
  isVerified,
  verifiedAt,
  onVerified
}: DnsVerificationStatusProps) {
  const verifyDomain = useVerifyDomain();
  const [lastCheck, setLastCheck] = useState<{
    verified: boolean;
    reason?: 'challenge_unavailable' | 'challenge_mismatch';
  } | null>(null);

  const handleVerify = async () => {
    if (!domain.trim()) return;
    try {
      const result = await verifyDomain.mutateAsync(domain);
      setLastCheck({
        verified: result.verified,
        reason: result.reason,
      });
      if (result.verified && onVerified) {
        onVerified();
      }
    } catch {
      setLastCheck({
        verified: false,
        reason: 'challenge_unavailable',
      });
    }
  };

  if (isVerified) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge>Verificado</Badge>
        {verifiedAt && (
          <span className={SS}>em {new Date(verifiedAt).toLocaleDateString('pt-BR')}</span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[10px]">
      <div className="flex flex-wrap items-center gap-[10px]">
        <Badge tone="o">Aguardando verificação</Badge>
        <button type="button" className={B_SM} onClick={handleVerify} disabled={verifyDomain.isPending || !domain.trim()}>
          {verifyDomain.isPending ? "Verificando…" : "Verificar agora"}
        </button>
      </div>

      {lastCheck && !lastCheck.verified && (
        <div className="flex flex-col gap-1 rounded-[6px] bg-white px-[11px] py-[10px] dark:bg-white/[.06]" role="alert">
          <p className="m-0 text-[12px] text-[#b3330f] dark:text-[#ff8a73]">Domínio ainda não configurado</p>
          <p className={cn(SS, "leading-[1.45]")}>
            {lastCheck.reason === 'challenge_mismatch'
              ? 'O domínio respondeu, mas o token não confere. Copie novamente o Worker gerado para este domínio e publique.'
              : 'Não encontramos o token de verificação. Confira se o Worker está publicado e se a rota do domínio está ativa.'}
          </p>
          <p className={cn(SS, "leading-[1.45]")}>
            Testar em{' '}
            <a href={`https://${domain}`} target="_blank" rel="noopener noreferrer" className={LINK}>
              {domain}
            </a>
            {' '}ou verifique DNS em{' '}
            <a href="https://dnschecker.org" target="_blank" rel="noopener noreferrer" className={LINK}>
              dnschecker.org
            </a>
          </p>
        </div>
      )}

      {lastCheck?.verified && (
        <div className="flex">
          <Badge>Domínio verificado com sucesso</Badge>
        </div>
      )}
    </div>
  );
}
