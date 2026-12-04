import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
import { z } from 'zod';
import { prisma } from '../../infrastructure/db/prisma.js';

export const MAX_HISTORY_BODY = 3 * 1024 * 1024;
const MAX_CONTENT = 2 * 1024 * 1024;
export interface HistoryLimits { quotaBytes: number; maxBackups: number }
export class HistoryBackupError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const invalid = () => new HistoryBackupError(400, 'INVALID_ENCRYPTED_HISTORY', 'El archivo cifrado no es válido.');
const id = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const base64 = (max: number, exact?: number) => z.string().max(4 * Math.ceil(max / 3)).refine(value => {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(value)) return false;
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length > max || (exact !== undefined && bytes.length !== exact)) return false;
  return value === bytes.toString('base64url') || value === bytes.toString('base64').replaceAll('+', '-').replaceAll('/', '_');
});
const box = (max: number, exact?: number) => z.object({ nonce: base64(12, 12),
  ciphertext: base64(max, exact), tag: base64(16, 16) }).strict();
const envelope = z.object({ format: z.literal('kuvi-clinical-history-backup'), version: z.literal(1),
  ownerId: id, vaultId: id, salt: base64(32,32),
  content: box(MAX_CONTENT).refine(value => value.ciphertext.length > 0) }).strict();

export function backupId(value: unknown): string {
  const parsed = id.safeParse(value);
  if (!parsed.success) throw invalid();
  return parsed.data;
}
export function historyLimits(options: Partial<HistoryLimits> = {}): HistoryLimits {
  const quotaBytes = options.quotaBytes ?? Number(process.env.HISTORY_BACKUP_QUOTA_BYTES ?? 30 * 1024 * 1024);
  const maxBackups = options.maxBackups ?? Number(process.env.HISTORY_BACKUP_MAX_FILES ?? 10);
  if (!Number.isSafeInteger(quotaBytes) || quotaBytes < 1 || quotaBytes > 30 * 1024 * 1024 ||
      !Number.isSafeInteger(maxBackups) || maxBackups < 1 || maxBackups > 10) {
    throw new Error('Invalid history backup limits');
  }
  return { quotaBytes, maxBackups };
}
export function parseHistoryBackup(userId: string, requestedId: string, input: unknown) {
  if (!Buffer.isBuffer(input) || input.length === 0 || input.length > MAX_HISTORY_BODY) throw invalid();
  let value: unknown;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(input)); }
  catch { throw invalid(); }
  const parsed = envelope.safeParse(value);
  if (!parsed.success || parsed.data.ownerId !== userId) throw invalid();
  return { bytes: input, vaultId: parsed.data.vaultId,
    sha256: createHash('sha256').update(input).digest('hex') };
}
const select = { backupId: true, sha256: true, sizeBytes: true, createdAt: true } as const;

export async function putHistoryBackup(userId: string, requestedId: string, input: unknown, limits: HistoryLimits) {
  const document = parseHistoryBackup(userId, backupId(requestedId), input);
  return prisma.$transaction(async tx => {
    // Every writer for an account takes the same lock before checking quotas.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`documents:${userId}`}))::text`;
    const existing = await tx.clinicalHistoryBackup.findUnique({ where: { userId_backupId: { userId, backupId: requestedId } } });
    if (existing) {
      if (existing.sha256 !== document.sha256 || !Buffer.from(existing.content).equals(document.bytes)) {
        throw new HistoryBackupError(409, 'HISTORY_BACKUP_CONFLICT', 'Ya existe una copia distinta. No se sustituyó el respaldo.');
      }
      return { result: 'OK', backupId: requestedId, sha256: existing.sha256, sizeBytes: existing.sizeBytes, created: false };
    }
    const vault = await tx.documentBackupVault.findUnique({ where: { userId } });
    if (vault && vault.vaultId !== document.vaultId) {
      throw new HistoryBackupError(409, 'DOCUMENT_VAULT_MISMATCH', 'El respaldo pertenece a otra clave de recuperación. No se modificó.');
    }
    const usage = await tx.clinicalHistoryBackup.aggregate({ where: { userId }, _sum: { sizeBytes: true }, _count: true });
    if (usage._count >= limits.maxBackups || (usage._sum.sizeBytes ?? 0) + document.bytes.length > limits.quotaBytes) {
      throw new HistoryBackupError(409, 'HISTORY_QUOTA_EXCEEDED', 'El respaldo alcanzó su límite de espacio o cantidad de copias del historial.');
    }
    if (!vault) await tx.documentBackupVault.create({ data: { userId, vaultId: document.vaultId } });
    const saved = await tx.clinicalHistoryBackup.create({ data: { userId, backupId: requestedId,
      content: new Uint8Array(document.bytes), sha256: document.sha256, sizeBytes: document.bytes.length } });
    return { result: 'OK', backupId: requestedId, sha256: saved.sha256, sizeBytes: saved.sizeBytes, created: true };
  }, { maxWait: 15000, timeout: 30000 });
}

export async function listHistoryBackups(userId: string, cursor: unknown, limits: HistoryLimits) {
  if (cursor !== undefined) backupId(cursor);
  const [vault, usage, rows] = await Promise.all([
    prisma.documentBackupVault.findUnique({ where: { userId } }),
    prisma.clinicalHistoryBackup.aggregate({ where: { userId }, _sum: { sizeBytes: true }, _count: true }),
    prisma.clinicalHistoryBackup.findMany({ where: { userId, ...(cursor ? { backupId: { gt: cursor as string } } : {}) },
      orderBy: { backupId: 'asc' }, take: 51, select }),
  ]);
  return { result: 'OK', vaultId: vault?.vaultId ?? null, quotaBytes: limits.quotaBytes,
    maxBackups: limits.maxBackups, usedBytes: usage._sum.sizeBytes ?? 0, count: usage._count,
    items: rows.slice(0, 50), nextCursor: rows.length > 50 ? rows[49]!.backupId : null };
}

export async function getHistoryBackup(userId: string, requestedId: string) {
  const row = await prisma.clinicalHistoryBackup.findUnique({ where: { userId_backupId: { userId, backupId: backupId(requestedId) } } });
  if (!row) throw new HistoryBackupError(404, 'HISTORY_BACKUP_NOT_FOUND', 'No se encontró esa copia de respaldo.');
  return row;
}

export async function deleteHistoryBackup(userId: string, requestedId: string, expectedHash: unknown) {
  backupId(requestedId);
  const match = typeof expectedHash === 'string' ? /^(?:"([a-f0-9]{64})"|([a-f0-9]{64}))$/.exec(expectedHash) : null;
  if (!match) throw invalid();
  const expected = match[1] ?? match[2];
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`documents:${userId}`}))::text`;
    const row = await tx.clinicalHistoryBackup.findUnique({ where: { userId_backupId: { userId, backupId: requestedId } } });
    if (!row) return { result: 'OK', deleted: false };
    if (row.sha256 !== expected) throw new HistoryBackupError(409, 'HISTORY_BACKUP_CONFLICT', 'La copia cambió. Actualiza antes de eliminarla.');
    await tx.clinicalHistoryBackup.delete({ where: { userId_backupId: { userId, backupId: requestedId } } });
    return { result: 'OK', deleted: true };
  });
}
