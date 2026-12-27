// 27/12 : « 2450000 DA » — l'espace fine des milliers (U+202F) est presque invisible avec la police Geist → espace insécable normale, partout.
const orig = Number.prototype.toLocaleString;
Number.prototype.toLocaleString = function (this: number, ...a: Parameters<typeof orig>) { return orig.apply(this, a).replace(/\u202f/g, '\u00a0'); };
export {};
