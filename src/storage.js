import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { STORAGE_DIR } from './config.js';

const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export function ensureStorageDir() {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
}

function detectMimeBySignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // PDF: %PDF-
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mime: 'application/pdf', ext: '.pdf' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

export function sanitizeFilename(name) {
  const base = path.basename(String(name || 'arquivo')).replace(/[^\w.\-() ]+/g, '_');
  return base.slice(0, 120) || 'arquivo';
}

export function savePrivateFile(db, { buffer, originalName, category, uploadedBy }) {
  ensureStorageDir();
  const detected = detectMimeBySignature(buffer);
  if (!detected) {
    const err = new Error('Formato de arquivo inválido ou corrompido.');
    err.statusCode = 400;
    throw err;
  }

  if (category === 'minutes_pdf') {
    if (detected.mime !== 'application/pdf') {
      const err = new Error('Apenas arquivos PDF válidos são permitidos para atas.');
      err.statusCode = 400;
      throw err;
    }
    if (buffer.length > MAX_PDF_BYTES) {
      const err = new Error('O arquivo PDF excede o limite de 15 MB.');
      err.statusCode = 400;
      throw err;
    }
  } else if (category === 'directory_photo') {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(detected.mime)) {
      const err = new Error('Apenas imagens JPG, PNG ou WebP são permitidas para fotos.');
      err.statusCode = 400;
      throw err;
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      const err = new Error('A imagem excede o limite de 5 MB.');
      err.statusCode = 400;
      throw err;
    }
  } else {
    const err = new Error('Categoria de arquivo inválida.');
    err.statusCode = 400;
    throw err;
  }

  const id = crypto.randomUUID();
  const storageName = `${id}${detected.ext}`;
  const fullPath = path.join(STORAGE_DIR, storageName);
  fs.writeFileSync(fullPath, buffer);

  const safeName = sanitizeFilename(originalName || `arquivo${detected.ext}`);
  db.prepare(
    `INSERT INTO files (id, original_name, mime_type, size_bytes, storage_name, category, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, safeName, detected.mime, buffer.length, storageName, category, uploadedBy || null);

  return {
    id,
    originalName: safeName,
    mimeType: detected.mime,
    sizeBytes: buffer.length
  };
}

export function getPrivateFile(db, id) {
  const row = db
    .prepare('SELECT id, original_name, mime_type, size_bytes, storage_name, category FROM files WHERE id = ?')
    .get(id);
  if (!row) return null;
  const fullPath = path.join(STORAGE_DIR, path.basename(row.storage_name));
  if (!fs.existsSync(fullPath)) return null;
  return { ...row, fullPath };
}

export function deletePrivateFile(db, id) {
  if (!id) return;
  const row = db.prepare('SELECT storage_name FROM files WHERE id = ?').get(id);
  if (row) {
    const fullPath = path.join(STORAGE_DIR, path.basename(row.storage_name));
    if (fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // Ignora erro de remoção se já foi excluído
      }
    }
    db.prepare('DELETE FROM files WHERE id = ?').run(id);
  }
}

function escapePdfText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

/**
 * Gera um PDF válido minimalista (sem dependências externas) para atas ilustrativas iniciais.
 */
export function buildSampleMinutePdf({ title, date, type, agenda }) {
  const lines = [
    'IGREJA CONGREGACIONAL DE VILA KENNEDY - IECVK',
    'Portal Administrativo - Gestao 2027',
    '----------------------------------------------------------------',
    `Documento: ${title}`,
    `Data: ${date}   |   Tipo: ${type}`,
    '',
    'Pauta / Resumo:',
    ...String(agenda || '')
      .match(/.{1,78}(\s|$)/g)
      .map((l) => l.trim()),
    '',
    '----------------------------------------------------------------',
    'Documento ilustrativo gerado automaticamente pelo Portal IECVK.',
    'Substitua este arquivo anexando o PDF oficial escaneado/assinado.'
  ];

  const streamLines = ['BT', '/F1 12 Tf', '56 770 Td', '18 TL'];
  lines.forEach((line, idx) => {
    const escaped = escapePdfText(line);
    if (idx === 0) {
      streamLines.push('/F1 14 Tf', `(${escaped}) Tj`, 'T*', '/F1 11 Tf');
    } else {
      streamLines.push(`(${escaped}) Tj`, 'T*');
    }
  });
  streamLines.push('ET');
  const stream = streamLines.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
