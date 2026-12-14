import { cookies } from 'next/headers';
import { COOKIE_NAME, verifySession } from '@/lib/auth';

export const runtime = 'nodejs';
export const maxDuration = 60;

const TEXT_EXT = /\.(txt|md|markdown|csv|json|html?|rtf)$/i;

function clean(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

export async function POST(req: Request) {
  const jar = await cookies();
  if (!verifySession(jar.get(COOKIE_NAME)?.value)) {
    return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ ok: false, error: 'الملف كبير أو مش مقروء. جرّب ملف أصغر.' }, { status: 400 });
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return Response.json({ ok: false, error: 'مفيش ملف.' }, { status: 400 });
  }

  const name = file.name || 'document';
  const type = (file.type || '').toLowerCase();
  const arrayBuf = await file.arrayBuffer();
  // pdf.js only parses a plain Uint8Array here; a Node Buffer (or a pooled
  // backing store) makes it fail with "Invalid PDF structure".
  const bytes = new Uint8Array(arrayBuf.slice(0));
  const buffer = Buffer.from(bytes);

  try {
    let text = '';

    if (TEXT_EXT.test(name) || type.startsWith('text/')) {
      text = new TextDecoder('utf-8').decode(buffer);
    } else if (type === 'application/pdf' || /\.pdf$/i.test(name)) {
      const mod: any = await import('pdf-parse/lib/pdf-parse.js');
      const pdfParse = mod?.default || mod;
      const parsed = await pdfParse(bytes);
      text = parsed?.text || '';
    } else if (
      type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      /\.docx$/i.test(name)
    ) {
      const mammoth: any = await import('mammoth');
      const result = await (mammoth.default || mammoth).extractRawText({ buffer });
      text = result?.value || '';
    } else if (/\.doc$/i.test(name)) {
      return Response.json(
        { ok: false, error: 'ملفات .doc القديمة مش مدعومة. حوّلها لـ .docx أو PDF أو ارفع النص.' },
        { status: 415 },
      );
    } else {
      return Response.json(
        { ok: false, error: 'الملف ده مش مدعوم. ارفع PDF أو DOCX أو TXT.' },
        { status: 415 },
      );
    }

    text = clean(text);
    if (text.length < 40) {
      return Response.json(
        { ok: false, error: 'مش قدرت أقرأ نص من الملف ده (يمكن يكون صور ممسوحة). ارفع ملف نصه واضح.' },
        { status: 422 },
      );
    }

    return Response.json({ ok: true, name, text, chars: text.length });
  } catch (err: any) {
    return Response.json(
      { ok: false, error: `مش قدرت أقرأ الملف: ${String(err?.message || err).slice(0, 140)}` },
      { status: 500 },
    );
  }
}
