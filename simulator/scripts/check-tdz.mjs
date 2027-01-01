// Repère « const x » lu avant sa déclaration dans une fonction exécutée tout de suite (filter, map, sort…) : TypeScript ne le voit pas, l'écran devient noir.
// Usage : node scripts/check-tdz.mjs   (sortie 1 si trouvé)
import ts from 'typescript';
const cfg = ts.getParsedCommandLineOfConfigFile('tsconfig.json', {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(String(d.messageText)); } });
const prog = ts.createProgram(cfg.fileNames, cfg.options), ck = prog.getTypeChecker(), NOW = /^(filter|map|flatMap|some|every|find|findIndex|findLast|sort|reduce|forEach|from|useMemo|useState)$/;
const fnOf = n => { let p = n.parent; while (p && !ts.isFunctionLike(p) && !ts.isSourceFile(p)) p = p.parent; return p; };
let bad = 0;
for (const sf of prog.getSourceFiles()) {
  if (sf.isDeclarationFile || sf.fileName.includes('node_modules')) continue;
  const go = n => {
    if (ts.isIdentifier(n)) {
      const d = ck.getSymbolAtLocation(n)?.valueDeclaration;
      if (d && d.getSourceFile() === sf && ts.isVariableDeclaration(d) && (d.parent.flags & ts.NodeFlags.BlockScoped) && n.pos < d.pos) {
        const home = fnOf(d); let f = fnOf(n), now = true;
        while (f && f !== home && now) { const c = f.parent; now = ts.isCallExpression(c) && c.arguments.includes(f) && NOW.test(ts.isPropertyAccessExpression(c.expression) ? c.expression.name.text : c.expression.getText(sf)); f = fnOf(f); }
        if (f === home && now && !ts.isSourceFile(home)) { bad++; console.log(`${sf.fileName.split('/src/')[1]}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} « ${n.text} » lu avant sa ligne`); }
      }
    }
    ts.forEachChild(n, go);
  };
  go(sf);
}
console.log(bad ? `❌ ${bad}` : '✅ aucun « utilisé trop tôt »'); process.exit(bad ? 1 : 0);
