/**
 * @file Conjur policy (MAML) grammar for tree-sitter
 * @author Robin Gruyters <2082795+rgruyters@users.noreply.github.com>
 * @license MIT
 *
 * Conjur policies are YAML documents whose nodes are tagged with Conjur
 * statement tags (`!policy`, `!variable`, `!permit`, ...). This grammar parses
 * the block/flow YAML subset Conjur policies use, and turns every Conjur
 * statement into its own node type, so `- !variable db/password` becomes
 * `(variable (tag) id: (plain_scalar))`.
 *
 * Indentation is handled by the external scanner in src/scanner.c, which
 * emits `_indent`, `_dedent` and `_newline` tokens (Python style), treats a
 * block sequence `- ` as opening an indentation level at the column of the
 * item's content, and lexes `|` / `>` block scalars.
 */

/// <reference types="tree-sitter-cli/dsl" />
// @ts-check

// Conjur statement tags: rule name -> YAML tag.
const STATEMENTS = {
  policy: '!policy',
  user: '!user',
  host: '!host',
  group: '!group',
  layer: '!layer',
  variable: '!variable',
  webservice: '!webservice',
  host_factory: '!host-factory',
  grant: '!grant',
  revoke: '!revoke',
  permit: '!permit',
  deny: '!deny',
  delete: '!delete',
  update: '!update',
};

// First character of a plain scalar: anything but whitespace and YAML
// indicators. `-`, `?` and `:` may start one when a non-space follows.
const PLAIN_FIRST = choice(
  /[^\s\-?:,\[\]{}#&*!|>'"%@`]/,
  /[-?:][^\s,\[\]{}]/,
);

// In block context a plain scalar runs until `: `, ` #` or the end of line.
const BLOCK_PLAIN_REST = choice(
  /[^\s:]/,
  /:[^\s]/,
  /[ \t]+[^\s#:]/,
  /[ \t]+:[^\s]/,
);

// In flow context `,[]{}` end a plain scalar as well.
const FLOW_PLAIN_REST = choice(
  /[^\s:,\[\]{}]/,
  /:[^\s,\[\]{}]/,
  /[ \t]+[^\s#:,\[\]{}]/,
  /[ \t]+:[^\s,\[\]{}]/,
);

/**
 * @param {RuleOrLiteral} rule
 * @param {RuleOrLiteral} separator
 */
function commaSep1(rule, separator = ',') {
  return seq(rule, repeat(seq(separator, rule)), optional(separator));
}

export default grammar({
  name: 'conjur',

  externals: $ => [
    $._newline,
    $._indent,
    $._dedent,
    $._dash,          // `- ` followed by content on the same line
    $._dash_bare,     // `-` followed by end of line or a comment
    $.block_scalar,
    $._error_sentinel,
  ],

  extras: $ => [/[ \t\r\n\f]/, $.comment],

  rules: {
    source_file: $ => seq(
      optional(seq('---', $._newline)),
      optional($._block_body),
    ),

    // Content of a node that starts at the current indentation level:
    // the document root, a sequence item, or an indented mapping value.
    _block_body: $ => choice(
      field('value', choice($.block_sequence, $.block_mapping, $._item_statement)),
      $._line_value,
      seq(
        $.anchor,
        choice(
          seq($._newline, field('value', choice($.block_sequence, $.block_mapping))),
          $._line_value,
          field('value', $._item_statement),
        ),
      ),
    ),

    // A value that fits on the rest of the current line.
    _line_value: $ => seq(field('value', choice($._inline_value, $.block_scalar)), $._newline),

    _inline_value: $ => choice(
      $.plain_scalar,
      $.double_quote_scalar,
      $.single_quote_scalar,
      $.alias,
      $.flow_sequence,
      $.flow_mapping,
      $.tagged_value,
    ),

    // ---------------------------------------------------------------------
    // Block collections

    block_sequence: $ => repeat1($.sequence_item),

    sequence_item: $ => choice(
      seq(alias($._dash, '-'), $._block_body, $._dedent),
      seq(
        alias($._dash_bare, '-'),
        choice($._newline, seq($._indent, $._block_body, $._dedent)),
      ),
    ),

    block_mapping: $ => repeat1($.pair),

    pair: $ => seq(
      field('key', $._key),
      ':',
      optional($.anchor),
      choice(
        $._line_value,
        field('value', $._value_statement),
        // `key:` followed by a sequence at the same indentation, or nothing.
        seq($._newline, optional(field('value', $.block_sequence))),
        seq($._indent, $._block_body, $._dedent),
      ),
    ),

    _key: $ => choice(
      alias($.plain_scalar, $.key),
      $.double_quote_scalar,
      $.single_quote_scalar,
    ),

    // ---------------------------------------------------------------------
    // Conjur statements. Every statement has three forms, aliased to one
    // node type:
    //   * item form: in a sequence item or at the root; attributes may follow
    //     on the next lines at the same indentation (`- !policy\n  id: x`).
    //   * value form: as a mapping value (`role: !group admins`).
    //   * flow form: inside `[...]` / `{...}`.

    _item_statement: $ => choice(
      ...Object.keys(STATEMENTS).map(name => $[name]),
    ),

    _value_statement: $ => choice(
      ...Object.keys(STATEMENTS).map(name =>
        alias($[`_${name}_value`], $[name]),
      ),
    ),

    _flow_statement: $ => choice(
      ...Object.keys(STATEMENTS).map(name =>
        alias($[`_${name}_flow`], $[name]),
      ),
    ),

    ...Object.fromEntries(
      Object.entries(STATEMENTS).flatMap(([name, tag]) => [
        [name, $ => seq(
          alias(tag, $.tag),
          choice(
            seq($._statement_inline, $._newline),
            seq($._newline, optional(field('attributes', $.block_mapping))),
            seq($._indent, field('attributes', $.block_mapping), $._dedent),
          ),
        )],
        [`_${name}_value`, $ => seq(
          alias(tag, $.tag),
          choice(
            seq(optional($._statement_inline), $._newline),
            seq($._indent, field('attributes', $.block_mapping), $._dedent),
          ),
        )],
        [`_${name}_flow`, $ => seq(
          alias(tag, $.tag),
          optional(choice(
            field('id', choice(
              alias($._flow_plain_scalar, $.plain_scalar),
              $.double_quote_scalar,
              $.single_quote_scalar,
            )),
            field('attributes', $.flow_mapping),
          )),
        )],
      ]),
    ),

    // `!variable db-password` or `!user { id: alice, owner: ... }`
    _statement_inline: $ => choice(
      field('id', choice(
        $.plain_scalar,
        $.double_quote_scalar,
        $.single_quote_scalar,
      )),
      field('attributes', $.flow_mapping),
    ),

    // A node with a non-Conjur tag, e.g. `!!str 42`.
    tagged_value: $ => seq(
      $.tag,
      optional(choice(
        $.plain_scalar,
        $.double_quote_scalar,
        $.single_quote_scalar,
        $.flow_sequence,
        $.flow_mapping,
      )),
    ),

    // ---------------------------------------------------------------------
    // Flow collections

    flow_sequence: $ => seq('[', optional(commaSep1($._flow_node)), ']'),

    flow_mapping: $ => seq('{', optional(commaSep1($.flow_pair)), '}'),

    flow_pair: $ => seq(
      field('key', choice(
        alias($._flow_plain_scalar, $.key),
        $.double_quote_scalar,
        $.single_quote_scalar,
      )),
      ':',
      optional(field('value', $._flow_node)),
    ),

    _flow_node: $ => choice(
      alias($._flow_plain_scalar, $.plain_scalar),
      $.double_quote_scalar,
      $.single_quote_scalar,
      $.alias,
      $.flow_sequence,
      $.flow_mapping,
      $._flow_statement,
      alias($._flow_tagged_value, $.tagged_value),
      seq($.anchor, $._flow_node),
    ),

    _flow_tagged_value: $ => seq(
      $.tag,
      optional(choice(
        alias($._flow_plain_scalar, $.plain_scalar),
        $.double_quote_scalar,
        $.single_quote_scalar,
        $.flow_sequence,
        $.flow_mapping,
      )),
    ),

    // ---------------------------------------------------------------------
    // Tokens

    plain_scalar: _ => token(seq(PLAIN_FIRST, repeat(BLOCK_PLAIN_REST))),

    _flow_plain_scalar: _ => token(seq(PLAIN_FIRST, repeat(FLOW_PLAIN_REST))),

    double_quote_scalar: _ => token(seq('"', repeat(choice(/[^"\\]/, /\\(.|\n)/)), '"')),

    single_quote_scalar: _ => token(seq('\'', repeat(choice(/[^']/, '\'\'')), '\'')),

    tag: _ => /![^\s,\[\]{}]*/,

    anchor: _ => /&[^\s,\[\]{}]+/,

    alias: _ => /\*[^\s,\[\]{}]+/,

    comment: _ => token(seq('#', /.*/)),
  },
});
