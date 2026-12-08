'use client';

import Link from 'next/link';
import { Building2, LogOut, ShieldCheck } from 'lucide-react';
import { AuthSplitLayout } from '@/components/features/auth/AuthSplitLayout';

type NoOrganizationEmptyStateProps = {
  onSignOut?: () => void;
  signingOut?: boolean;
  error?: string | null;
  onOpenSuperAdmin?: () => void;
};

/** Approved Acesso prototype: the empty state lives in the login shell, with an icon block and stacked actions. */
export function NoOrganizationEmptyState({
  onSignOut,
  signingOut = false,
  error,
  onOpenSuperAdmin,
}: NoOrganizationEmptyStateProps) {
  return (
    <AuthSplitLayout contentLabel="Acesso sem organização" heroMedia="video">
      <div className="w-full max-w-[400px] text-left">
        <span
          aria-hidden="true"
          className="mb-4 flex h-10 w-10 items-center justify-center rounded-[8px] bg-primary/50 text-white"
        >
          <Building2 className="h-5 w-5" strokeWidth={1.6} />
        </span>
        <h1 className="text-[20px] font-normal text-[var(--app-text-primary)]">
          Você ainda não faz parte de nenhuma organização
        </h1>
        <p className="mt-1.5 text-[12px] font-light leading-[18px] text-[var(--app-text-secondary)]">
          Peça um convite ao gestor da sua imobiliária ou crie a conta da sua empresa.
        </p>

        <div className="mt-8 flex w-full flex-col gap-2">
          <Link
            href="/cadastro"
            className="auth-primary-action inline-flex h-12 w-full items-center justify-center rounded-[6px] text-[12px] font-light outline-none transition-colors"
          >
            Criar conta da minha imobiliária
          </Link>
          <button
            type="button"
            onClick={onSignOut}
            disabled={!onSignOut || signingOut}
            title={onSignOut ? undefined : 'Prévia visual: sair está desativado'}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[6px] border-0 bg-[var(--app-surface-solid)] text-[12px] font-light text-[var(--app-text-secondary)] outline-none transition-colors hover:bg-[var(--app-surface-hover)] hover:text-[var(--app-text-primary)] focus-visible:ring-1 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.6} />
            {signingOut ? 'Saindo...' : 'Sair da conta'}
          </button>
        </div>

        {onOpenSuperAdmin ? (
          <button
            type="button"
            onClick={onOpenSuperAdmin}
            className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 text-[12px] font-light text-[var(--app-text-tertiary)] underline-offset-4 transition-colors hover:text-[var(--app-text-primary)] hover:underline"
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={1.6} />
            Acessar Painel Super Admin
          </button>
        ) : null}

        {error ? (
          <p role="alert" className="mt-4 text-[12px] font-light text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </AuthSplitLayout>
  );
}
