; When several patterns capture the same node, the later one wins (as in the
; tree-sitter CLI and Neovim), so general patterns come first.

[
  (plain_scalar)
  (double_quote_scalar)
  (single_quote_scalar)
  (block_scalar)
] @string

; Predicates stick to `#any-of?` and regexes that read the same in Rust
; (tree-sitter CLI) and Vim (Neovim) syntax.
((plain_scalar) @boolean
  (#any-of? @boolean "true" "false" "True" "False" "TRUE" "FALSE" "yes" "no"))
((plain_scalar) @constant.builtin
  (#any-of? @constant.builtin "null" "Null" "NULL" "~"))
((plain_scalar) @number
  (#match? @number "^[-+]*[0-9][0-9]*$"))

(key) @property

(anchor) @label
(alias) @label

; Any non-Conjur YAML tag
(tagged_value (tag) @type)

; Conjur statement tags: !policy, !variable, !permit, ...
(policy (tag) @keyword)
(user (tag) @keyword)
(host (tag) @keyword)
(group (tag) @keyword)
(layer (tag) @keyword)
(variable (tag) @keyword)
(webservice (tag) @keyword)
(host_factory (tag) @keyword)
(grant (tag) @keyword)
(revoke (tag) @keyword)
(permit (tag) @keyword)
(deny (tag) @keyword)
(delete (tag) @keyword)
(update (tag) @keyword)

; Statement identifiers: `- !variable db/password`
(_ id: (_) @variable)

; Privileges: `privileges: [ read, execute ]`
(pair
  key: (key) @_key
  value: (flow_sequence ((plain_scalar) @constant.builtin ","?)+)
  (#eq? @_key "privileges"))

; Privileges as a block list. The tree-sitter CLI highlighter only applies this
; to the first item; editors that evaluate each match on its own get them all.
(pair
  key: (key) @_key
  value: (block_sequence (sequence_item (plain_scalar) @constant.builtin))
  (#eq? @_key "privileges"))

; `privilege: update`
(pair
  key: (key) @_key
  value: (plain_scalar) @constant.builtin
  (#eq? @_key "privilege"))

[":" "," "-"] @punctuation.delimiter
["[" "]" "{" "}"] @punctuation.bracket
"---" @punctuation.special

(comment) @comment
