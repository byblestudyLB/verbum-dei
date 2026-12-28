export function convertReference(reference) {
  return reference.normalize("NFKC").replace(/\p{M}/gu, "")
    .replace(/[٠-٩]/g, digit =>
      "٠١٢٣٤٥٦٧٨٩".indexOf(digit)
    )
    .replace(/^\s*2\s*صموئيل\s*/g, "2 Samuel ")
    .replace(/^\s*1\s*صموئيل\s*/g, "1 Samuel ")
    .replace(/تك\s*/g, "Genesis ")
    .replace(/عب\s*/g, "Hebrews ")
    .replace(/^رؤ\s*/g, "Revelation ")
    .replace(/^\s*2\s*كور(?:نثوس)?\s*/g, "2 Corinthians ")
    .replace(/يو\s*/g, "John ")
    .replace(/^متى?\s*/g, "Matthew ")
    .replace(/مر\s*/g, "Mark ")
    .replace(/لو\s*/g, "Luke ")
    .replace(/^أشعيا\s*/g, "Isaiah ")
    // Match longer OLM abbreviations before shorter prefixes:
    // "روم" (Romans) must be handled before "رو", otherwise the final
    // Arabic letter is left behind and the API receives an invalid book name.
    .replace(/روم\s*/g, "Romans ")
    .replace(/رو\s*/g, "Romans ")
    .replace(/أع\s*/g, "Acts ")
    .replace(/غل\s*/g, "Galatians ")
    .replace(/^[أإآا]ف\s*(?=\d)/g, "Ephesians ")
    .replace(/في\s*/g, "Philippians ")
    .replace(/كو\s*/g, "Colossians ")
    .replace(/\s*\/\s*/g, ":")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s*،\s*/g, ",")
    // OLM cites the Christmas prophecy as Isaiah 8:23, 9:1-5. The bundled WEB
    // text has Isaiah 8 ending at verse 22; its equivalent opening verse is 9:1.
    // Normalize only this known numbering difference for the local WEB lookup.
    .replace(/^Isaiah\s+8:23,\s*9:1-5$/i, "Isaiah 9:1-5")
    // OLM sometimes specifies the second half of a verse (e.g. 11ب).
    // The public English Bible API serves whole verses, so fetch the enclosing
    // verse and explicitly identify that limitation in the version metadata.
    .replace(/(\d+)\s*[أابج]\b/g, "$1")
    .replace(/(\d+)[أابج](?=\s*[-,]|$)/g, "$1")
    .trim();
}
