export function convertReference(reference) {
  return reference.normalize("NFKC").replace(/\p{M}/gu, "")
    .replace(/[٠-٩]/g, digit =>
      "٠١٢٣٤٥٦٧٨٩".indexOf(digit)
    )
    .replace(/^\s*2\s*صموئيل\s*/g, "2 Samuel ")
    .replace(/^\s*1\s*صموئيل\s*/g, "1 Samuel ")
    .replace(/تك\s*/g, "Genesis ")
    .replace(/عب\s*/g, "Hebrews ")
    .replace(/يو\s*/g, "John ")
    .replace(/^متى?\s*/g, "Matthew ")
    .replace(/مر\s*/g, "Mark ")
    .replace(/لو\s*/g, "Luke ")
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
    // OLM sometimes specifies the second half of a verse (e.g. 11ب).
    // The public English Bible API serves whole verses, so fetch the enclosing
    // verse and explicitly identify that limitation in the version metadata.
    .replace(/(\d+)\s*[أابج]\b/g, "$1")
    .replace(/(\d+)[أابج](?=\s*[-,]|$)/g, "$1")
    .trim();
}
