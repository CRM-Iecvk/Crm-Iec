const MAX_MULTIPART_BYTES = 20 * 1024 * 1024; // 20 MB

export function readRawBody(req, maxBytes = MAX_MULTIPART_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Tamanho da requisição excedeu o limite permitido.');
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function parseMultipartForm(req) {
  const contentType = req.headers['content-type'] || '';
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!match) {
    const err = new Error('Cabeçalho multipart/form-data inválido.');
    err.statusCode = 400;
    throw err;
  }

  const boundary = match[1] || match[2];
  const raw = await readRawBody(req, MAX_MULTIPART_BYTES);
  const boundaryBuf = Buffer.from(`--${boundary}`);
  const fields = {};
  const files = {};

  let pos = raw.indexOf(boundaryBuf);
  while (pos !== -1) {
    const start = pos + boundaryBuf.length;
    // Check for closing "--"
    if (raw[start] === 0x2d && raw[start + 1] === 0x2d) break;

    const nextPos = raw.indexOf(boundaryBuf, start);
    if (nextPos === -1) break;

    // Skip leading CRLF
    let partStart = start;
    if (raw[partStart] === 0x0d && raw[partStart + 1] === 0x0a) partStart += 2;

    // Strip trailing CRLF before next boundary
    let partEnd = nextPos;
    if (raw[partEnd - 2] === 0x0d && raw[partEnd - 1] === 0x0a) partEnd -= 2;

    const part = raw.subarray(partStart, partEnd);
    const headerSep = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerSep !== -1) {
      const headerText = part.subarray(0, headerSep).toString('utf8');
      const body = part.subarray(headerSep + 4);
      const dispMatch = headerText.match(/content-disposition:\s*form-data;\s*([^\r\n]+)/i);

      if (dispMatch) {
        const nameMatch = dispMatch[1].match(/name="([^"]+)"/i);
        const filenameMatch = dispMatch[1].match(/filename="([^"]*)"/i);
        const mimeMatch = headerText.match(/content-type:\s*([^\r\n]+)/i);

        if (nameMatch) {
          const fieldName = nameMatch[1];
          if (filenameMatch) {
            if (filenameMatch[1] && body.length > 0) {
              files[fieldName] = {
                originalName: filenameMatch[1],
                mimeType: mimeMatch ? mimeMatch[1].trim() : 'application/octet-stream',
                buffer: Buffer.from(body)
              };
            }
          } else {
            fields[fieldName] = body.toString('utf8');
          }
        }
      }
    }

    pos = nextPos;
  }

  return { fields, files };
}
