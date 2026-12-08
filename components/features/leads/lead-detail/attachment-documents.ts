/**
 * Lead documents carry no type column, so the chosen type travels in the file name
 * ("Proposta - arquivo.pdf") and the filters read it back from there.
 */
export type AttachmentDocumentType = 'proposta' | 'contrato' | 'pessoal' | 'renda' | 'outro';
export type AttachmentFilter = 'todos' | 'propostas' | 'contratos' | 'pessoais' | 'renda';

export const ATTACHMENT_DOCUMENT_TYPES: Array<{ id: AttachmentDocumentType; label: string; prefix: string | null }> = [
  { id: 'proposta', label: 'Proposta', prefix: 'Proposta' },
  { id: 'contrato', label: 'Contrato', prefix: 'Contrato' },
  { id: 'pessoal', label: 'Documento pessoal', prefix: 'Documento pessoal' },
  { id: 'renda', label: 'Comprovante de renda', prefix: 'Comprovante de renda' },
  { id: 'outro', label: 'Outro', prefix: null },
];

export const ATTACHMENT_FILTERS: Array<{ id: AttachmentFilter; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'propostas', label: 'Propostas' },
  { id: 'contratos', label: 'Contratos' },
  { id: 'pessoais', label: 'Pessoais' },
  { id: 'renda', label: 'Renda' },
];

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export function attachmentDocumentCategory(fileName: string | null | undefined): Exclude<AttachmentFilter, 'todos'> | null {
  const name = normalize(fileName || '');
  if (/^propostas?\b/.test(name)) return 'propostas';
  if (/^contratos?\b/.test(name)) return 'contratos';
  if (/^(documento pessoal|documentos pessoais|rg|cnh|cpf)\b/.test(name)) return 'pessoais';
  if (/^(comprovante de renda|renda|holerite|irpf)\b/.test(name)) return 'renda';
  return null;
}

/** Keeps the original file untouched when no type is chosen or the name already carries that type. */
export function namedAttachmentFile(file: File, type: AttachmentDocumentType): File {
  const prefix = ATTACHMENT_DOCUMENT_TYPES.find((item) => item.id === type)?.prefix;
  if (!prefix || normalize(file.name).startsWith(normalize(prefix))) return file;
  return new File([file], `${prefix} - ${file.name}`, { type: file.type, lastModified: file.lastModified });
}

export function formatAttachmentSize(bytes: number | null | undefined) {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
