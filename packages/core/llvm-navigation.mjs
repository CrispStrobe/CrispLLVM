// LLVM-13. Resolve only names that Clang has bound to a declaration.
// One short-lived index per request. AST IDs are local to each invocation.
// The browser bundle embeds this function. Module clients load it on demand.
export function navigationIndex(inputs, at) {
  const decoder = new TextDecoder();
  // Coordinates are physical UTF-8 byte positions, even with #line directives.
  function position({ file, offset, length }) {
    const src = inputs[file];
    let line = 1, start = 0;
    for (let i = 0; i < offset; i++) {
      if (src[i] === 13 && src[i + 1] === 10) i++;
      if (src[i] === 10 || src[i] === 13) { line++; start = i + 1; }
    }
    return { file, line, column: offset - start + 1, length };
  }
  const src = inputs[at.file];
  let cursor = 0;
  for (let line = 1; line < at.line; line++) {
    while (cursor < src.length && src[cursor] !== 10 && src[cursor] !== 13) cursor++;
    if (cursor >= src.length) throw new RangeError('line outside source');
    if (src[cursor] === 13 && src[cursor + 1] === 10) cursor++;
    cursor++;
  }
  const offset = cursor + at.column - 1;
  while (cursor < src.length && src[cursor] !== 10 && src[cursor] !== 13) cursor++;
  if (offset > cursor || (src[offset] & 0xc0) === 0x80) throw new RangeError('invalid UTF-8 byte column');
  const definitions = new Map();
  let symbol = null, link = null;

  function scan(text, primary) {
    const root = JSON.parse(text);
    if (root?.kind !== 'TranslationUnitDecl') throw new Error('invalid translation unit');
    const decls = new Map(), hits = new Map();
    // Clang elides repeated filenames, including across sibling nodes. Consume
    // coordinates in dump order. includedFrom identifies the parent, never
    // the file containing this token. Skip ambiguous macro expansion sites.
    let file;
    function location(loc) {
      if (!loc) return null;
      if (loc.spellingLoc || loc.expansionLoc) {
        location(loc.spellingLoc);
        location(loc.expansionLoc);
        return null;
      }
      if (loc.file) file = loc.file.replace(/^\/work\//, '').replace(/^(?:\.\/)+/, '');
      if (!Object.hasOwn(inputs, file) || !Number.isSafeInteger(loc.offset) ||
          loc.offset < 0 || !Number.isSafeInteger(loc.tokLen) || loc.tokLen <= 0 ||
          loc.offset + loc.tokLen > inputs[file].length) return null;
      return { file, offset: loc.offset, length: loc.tokLen };
    }
    const matches = (loc, name) => loc && name && loc.length <= 1024 &&
      decoder.decode(inputs[loc.file].subarray(loc.offset, loc.offset + loc.length)) === name;
    function hit(id, loc) {
      if (primary && id && loc?.file === at.file && offset >= loc.offset && offset < loc.offset + loc.length) {
        hits.set(id, loc);
      }
    }
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      const loc = location(node.loc);
      location(node.range?.begin);
      const end = location(node.range?.end);
      const children = node.inner || [];
      if (!node.isImplicit && node.id && node.name && node.kind?.endsWith('Decl') && matches(loc, node.name)) {
        const callable = ['FunctionDecl', 'CXXMethodDecl'].includes(node.kind);
        const defined = callable ? children.some((n) => n.kind === 'CompoundStmt') :
          node.kind === 'VarDecl' ? node.storageClass !== 'extern' || !!node.init :
          ['FieldDecl', 'ParmVarDecl', 'EnumConstantDecl', 'TypedefDecl', 'TypeAliasDecl'].includes(node.kind)
            || !!node.completeDefinition;
        const type = node.type?.qualType || node.tagUsed || null;
        const key = callable && node.storageClass !== 'static' && node.mangledName && type
          ? JSON.stringify([node.kind, node.mangledName, type]) : null;
        decls.set(node.id, { name: node.name, kind: node.kind, type, key, loc, defined, previous: node.previousDecl });
        hit(node.id, loc);
      } else if (node.kind === 'DeclRefExpr') hit(node.referencedDecl?.id, end);
      else if (node.kind === 'MemberExpr') hit(node.referencedMemberDecl, end);
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
    // Redeclarations in the same AST form a previousDecl chain. The dump
    // visits earlier declarations first. Never join unrelated local names.
    const families = new Map();
    for (const [id, d] of decls) {
      d.family = decls.get(d.previous)?.family || id;
      if (!families.has(d.family)) families.set(d.family, []);
      families.get(d.family).push(d);
    }
    if (primary) {
      if (hits.size !== 1) return;
      const [[id, token]] = hits;
      const d = decls.get(id);
      if (!d || !matches(token, d.name)) return;
      const family = families.get(d.family);
      symbol = { name: d.name, kind: d.kind, type: d.type, range: position(token), declaration: position(d.loc) };
      for (const member of family) if (member.defined) add(member.loc);
      // Only follow a shared project declaration into another translation unit.
      // Equal spelling or equal pointer IDs from different ASTs do not suffice.
      if (!definitions.size && d.key && family.every((x) => x.key === d.key)) {
        link = { key: d.key, origins: new Set(family.map((x) => identity(x.loc))) };
      }
    } else if (link) {
      for (const family of families.values()) {
        if (family.every((d) => d.key === link.key) && family.some((d) => link.origins.has(identity(d.loc)))) {
          for (const d of family) if (d.defined) add(d.loc);
        }
      }
    }
  }
  const identity = (loc) => JSON.stringify([loc.file, loc.offset]);
  function add(loc) { definitions.set(identity(loc), loc); }
  return {
    scan,
    needsMore: () => link !== null,
    result() {
      return { symbol, definition: definitions.size === 1 ? position(definitions.values().next().value) : null,
        ambiguous: definitions.size > 1 };
    },
  };
}
