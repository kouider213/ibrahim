// 30/12 : bibliothèques mises à jour (xlsx, exceljs/unzipper, nodemailer, zod) — les usages réels marchent encore. Aucun envoi.
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import nodemailer from 'nodemailer';
import { z } from 'zod';
async function main() {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Mois'); ws.addRow(['Client', 'Total €']); ws.addRow(['Été à Oran', 350]);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const XLSX = await import('xlsx'), r = XLSX.read(buf, { type: 'buffer' });
  assert.match(XLSX.utils.sheet_to_csv(r.Sheets[r.SheetNames[0]!]!), /Été à Oran,350/);
  const c = XLSX.read(Buffer.from('nom;prix\nClio;35\n'), { type: 'buffer' }); assert.match(XLSX.utils.sheet_to_csv(c.Sheets[c.SheetNames[0]!]!), /Clio/);
  const back = new ExcelJS.Workbook(); await back.xlsx.load(buf as never); assert.equal(back.getWorksheet('Mois')!.getCell('B2').value, 350);
  const m = await nodemailer.createTransport({ streamTransport: true, buffer: true }).sendMail({ from: '"Dzaryx" <a@example.com>', to: 'b@example.com', subject: 'Code de vérification', html: '<b>123</b>' });
  assert.match(String((m as { message: Buffer }).message), /Subject: =\?UTF-8/);
  const s = z.object({ id: z.guid(), mail: z.string().email().optional().or(z.literal('')), n: z.number().int().min(1).optional() });
  assert.ok(s.safeParse({ id: '11111111-1111-1111-1111-111111111111', mail: '' }).success);
  const ko = s.safeParse({ id: 'x' }); assert.ok(!ko.success && ko.error.issues.length === 1);
  console.log('bibliothèques : ok'); process.exit(0);
}
void main().catch(e => { console.error(e); process.exit(1); });
