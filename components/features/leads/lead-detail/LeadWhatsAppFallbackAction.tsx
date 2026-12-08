'use client';

import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { isWhatsAppMobileDevice, type LeadWhatsAppFallbackLinks } from '@/lib/lead-whatsapp-fallback';

type LeadWhatsAppFallbackActionProps = {
  links: LeadWhatsAppFallbackLinks;
  mobile?: boolean;
  className?: string;
  portalClassName?: string;
  children: ReactNode;
};

export function LeadWhatsAppFallbackAction({ links, mobile, className, portalClassName, children }: LeadWhatsAppFallbackActionProps) {
  const isMobileDevice = mobile ?? isWhatsAppMobileDevice(typeof navigator === 'undefined' ? undefined : navigator);
  if (isMobileDevice) {
    return (
      <Button asChild size="sm" className={className}>
        <a href={links.mobile} target="_blank" rel="noopener noreferrer">{children}</a>
      </Button>
    );
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="sm" className={className}>{children}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className={portalClassName}>
        <DropdownMenuItem asChild>
          <a href={links.web} target="_blank" rel="noopener noreferrer">WhatsApp Web</a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={links.desktop}>Aplicativo do WhatsApp</a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
