; Indentation for nvim-treesitter's indentexpr.

[
  (pair value: (block_mapping))
  (pair value: (block_sequence))
  (pair value: (block_scalar))
  (sequence_item)
] @indent.begin

; Attributes of a statement in a mapping value (`role: !group` + body).
(pair
  value: (_ attributes: (block_mapping))) @indent.begin

(ERROR) @indent.auto
