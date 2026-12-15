# tree-sitter-conjur

A [tree-sitter](https://tree-sitter.github.io/) grammar for
[Conjur](https://www.conjur.org/) / CyberArk Secrets Manager policy files.

Conjur policies are YAML documents in which nodes are tagged with Conjur
statements (`!policy`, `!variable`, `!permit`, ...). A generic YAML parser sees
those tags as opaque strings. This grammar parses the YAML subset that policies
use and turns every Conjur statement into its own node type, so editors and tools
can work with statements, ids and attributes directly.

```yaml
- !permit
  role: !group secrets-users
  privileges: [ read, execute ]
  resources: *secrets
```

```query
(source_file
  value: (block_sequence
    (sequence_item
      value: (permit
        (tag)
        attributes: (block_mapping
          (pair
            key: (key)
            value: (group
              (tag)
              id: (plain_scalar)))
          (pair
            key: (key)
            value: (flow_sequence
              (plain_scalar)
              (plain_scalar)))
          (pair
            key: (key)
            value: (alias)))))))
```

## Supported syntax

### Conjur statements

Each of these tags gets its own node type:

| Tag              | Node            |
| ---------------- | --------------- |
| `!policy`        | `policy`        |
| `!user`          | `user`          |
| `!host`          | `host`          |
| `!group`         | `group`         |
| `!layer`         | `layer`         |
| `!variable`      | `variable`      |
| `!webservice`    | `webservice`    |
| `!host-factory`  | `host_factory`  |
| `!grant`         | `grant`         |
| `!revoke`        | `revoke`        |
| `!permit`        | `permit`        |
| `!deny`          | `deny`          |
| `!delete`        | `delete`        |
| `!update`        | `update`        |

A statement node always has a `(tag)` child, plus:

- an `id` field for the short form: `- !variable db-password`
- an `attributes` field for the long form, a `block_mapping` below the tag or an
  inline `flow_mapping`: `- !user { id: alice }`
- neither, for a bare reference: `- !layer`

The same node types are used for declarations (`- !group admins`), references
in attributes (`role: !group admins`) and statements in flow lists
(`resources: [ !variable a, !variable b ]`).

To add a statement, add it to the `STATEMENTS` table at the top of
[`grammar.js`](grammar.js) and regenerate.

### YAML

- block sequences and mappings, including lists at the same indentation as their
  key (`members:` followed by `- ...`) and compact mappings (`- id: foo`)
- flow sequences `[ ... ]` and flow mappings `{ ... }`
- plain, single-quoted and double-quoted scalars
- `|` and `>` block scalars
- anchors (`&secrets`) and aliases (`*secrets`)
- other tags (`!!str`), as `tagged_value`
- comments and the `---` document marker

Indentation is handled by an external scanner, [`src/scanner.c`](src/scanner.c).

### Limitations

- Plain scalars that continue on the next line are not supported.
- Only one document per file.
- A trailing comment on the last line of a sequence item is attached to the
  enclosing list rather than to the item.
- Error recovery is coarse: a syntax error tends to turn the surrounding block
  into a single `ERROR` node.

## Queries

| File                                               | Purpose                                         |
| -------------------------------------------------- | ----------------------------------------------- |
| [`queries/highlights.scm`](queries/highlights.scm) | Syntax highlighting                             |
| [`queries/folds.scm`](queries/folds.scm)           | Folding (Neovim)                                |
| [`queries/indents.scm`](queries/indents.scm)       | Indentation for nvim-treesitter's `indentexpr`  |

Highlights include:

- statement tags as `@keyword`
- statement ids as `@variable`
- keys as `@property`
- privileges as `@constant.builtin` (`privileges: [ read, execute ]`,
  `privilege: update`)
- anchors and aliases as `@label`
- booleans, null and integers

Where two patterns capture the same node, the later pattern wins, as in the
tree-sitter CLI and Neovim. Editors where the first pattern wins need the file
reordered.

The predicates only use `#any-of?`, `#eq?` and regular expressions that mean the
same thing in Rust (tree-sitter CLI) and Vim (Neovim) syntax.

Known gap: the tree-sitter CLI highlighter only colours the first item of a
privileges list written one item per line. Neovim highlights every item.

## Neovim

These instructions are for the `main` branch of
[nvim-treesitter](https://github.com/nvim-treesitter/nvim-treesitter) and
Neovim 0.11 or later.

Conjur policies use the normal `.yml` extension, so detect them by content and
give them the compound filetype `yaml.conjur`. That keeps Neovim's yaml
settings, while treesitter uses this parser. The `register` call is required:
without it, Neovim maps `yaml.conjur` to the `yaml` parser.

```lua
local statements = {}
for _, tag in ipairs({
  'policy', 'user', 'host', 'group', 'layer', 'variable', 'webservice',
  'host-factory', 'grant', 'revoke', 'permit', 'deny', 'delete', 'update',
}) do
  statements[tag] = true
end

vim.filetype.add({
  pattern = {
    ['.*%.ya?ml'] = function(_, bufnr)
      for _, line in ipairs(vim.api.nvim_buf_get_lines(bufnr, 0, 100, false)) do
        local tag = line:match('^%s*%-%s+!([%w-]+)') or line:match('^!([%w-]+)')
        if tag and statements[tag] then
          return 'yaml.conjur'
        end
      end
      -- nil: fall through to the regular yaml detection
    end,
  },
})

vim.treesitter.language.register('conjur', 'yaml.conjur')

vim.api.nvim_create_autocmd('User', {
  pattern = 'TSUpdate',
  callback = function()
    require('nvim-treesitter.parsers').conjur = {
      install_info = {
        url = 'https://github.com/cmdrrobin/tree-sitter-conjur',
        -- or, for a local checkout: path = '~/code/tree-sitter-conjur',
        queries = 'queries',
      },
    }
  end,
})
```

Then run `:TSInstall conjur`. nvim-treesitter's `main` branch doesn't turn on
features by itself, so start them from a `FileType` autocommand, as for any
other language:

```lua
vim.api.nvim_create_autocmd('FileType', {
  pattern = 'yaml.conjur',
  callback = function(args)
    vim.treesitter.start(args.buf)
    vim.bo[args.buf].indentexpr = "v:lua.require'nvim-treesitter'.indentexpr()"
  end,
})
```

With a local checkout (`path = ...`), the queries are symlinked, so query
changes apply when you reopen a file. After changing the grammar or scanner,
rebuild the parser with `:TSInstall! conjur`.

### yaml-language-server

To let [yaml-language-server](https://github.com/redhat-developer/yaml-language-server)
validate policy files without reporting the Conjur tags as unresolved, add the
filetype and declare the tags. Each tag can hold a scalar or a mapping. A
misspelled tag such as `!variabel` is still reported.

```lua
local conjur_tags = {}
for _, tag in ipairs({
  'policy', 'user', 'host', 'group', 'layer', 'variable', 'webservice',
  'host-factory', 'grant', 'revoke', 'permit', 'deny', 'delete', 'update',
}) do
  table.insert(conjur_tags, '!' .. tag .. ' scalar')
  table.insert(conjur_tags, '!' .. tag .. ' mapping')
end

vim.lsp.config('yamlls', {
  -- replaces nvim-lspconfig's default list, so repeat its entries
  filetypes = { 'yaml', 'yaml.docker-compose', 'yaml.gitlab', 'yaml.helm-values', 'yaml.conjur' },
  settings = {
    yaml = { customTags = conjur_tags },
  },
})
```

## Development

Requires the [tree-sitter CLI](https://github.com/tree-sitter/tree-sitter/tree/master/cli)
(0.26 or later) and a C compiler.

```sh
tree-sitter generate                     # regenerate src/ from grammar.js
tree-sitter test                         # corpus and highlight tests
tree-sitter parse examples/test.yaml     # print the syntax tree
tree-sitter playground                   # interactive playground (builds wasm)
```

- Corpus tests live in [`test/corpus/`](test/corpus).
- Highlight tests live in [`test/highlight/`](test/highlight). They use the
  `.conjur` extension because that is the file type listed in
  [`tree-sitter.json`](tree-sitter.json).
- After an intended change to the parse trees, update the expected output with
  `tree-sitter test --update` and review the diff.

Bindings for C, Go, Node.js, Python, Rust and Swift are generated in
[`bindings/`](bindings).

## License

[MIT](LICENSE)
