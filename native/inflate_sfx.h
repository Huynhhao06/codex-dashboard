/*
 * Pure freestanding ANSI C RFC-1951 DEFLATE streaming decompressor + table-driven CRC-32.
 * Zero libc / CRT dependencies. Constant ~96 KiB RAM footprint regardless of file size.
 * Compiles identically for Win32 x86_64 and macOS ARM64 for bit-exact build verification.
 */
#ifndef CODEX_INFLATE_SFX_H
#define CODEX_INFLATE_SFX_H

typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef unsigned long long u64;

static void sfx_crc32_init(u32 table[256]) {
  for (u32 i = 0; i < 256; i++) {
    u32 c = i;
    for (int k = 0; k < 8; k++) {
      c = (c >> 1) ^ (0xEDB88320u & (0u - (c & 1u)));
    }
    table[i] = c;
  }
}

static u32 sfx_crc32_update(const u32 table[256], u32 crc, const u8 *buf, u32 len) {
  u32 c = ~crc;
  for (u32 i = 0; i < len; i++) {
    c = table[(c ^ buf[i]) & 0xFFu] ^ (c >> 8);
  }
  return ~c;
}

typedef struct {
  u16 table[16];
  u16 trans[288];
} sfx_tree;

/* Reads up to `want` compressed bytes into `dst`; returns bytes read (>0), 0 on EOF, <0 on I/O error. */
typedef int (*sfx_read_fn)(void *ctx, u8 *dst, u32 want);
/* Flushes decompressed bytes; returns 0 on success, non-zero on write error. */
typedef int (*sfx_flush_fn)(void *ctx, const u8 *data, u32 len);

#define SFX_INBUF_SIZE 65536u
#define SFX_DICT_SIZE  32768u

typedef struct {
  sfx_read_fn read_src;
  void *read_ctx;
  u64 comp_remaining;

  u8 *inbuf;       /* 65536-byte input buffer */
  u32 in_pos;
  u32 in_len;

  u32 tag;
  u32 bitcount;

  u8 *dict;        /* 32768-byte sliding window */
  u32 dict_pos;
  u64 out_total;
  u64 out_limit;

  sfx_flush_fn flush;
  void *flush_ctx;

  sfx_tree ltree;
  sfx_tree dtree;
} sfx_inflate_state;

static int sfx_next_byte(sfx_inflate_state *d, u8 *out_b) {
  if (d->in_pos >= d->in_len) {
    if (d->comp_remaining == 0) return -1;
    u32 chunk = d->comp_remaining > SFX_INBUF_SIZE ? SFX_INBUF_SIZE : (u32)d->comp_remaining;
    int got = d->read_src(d->read_ctx, d->inbuf, chunk);
    if (got <= 0) return -1;
    d->in_pos = 0;
    d->in_len = (u32)got;
    d->comp_remaining -= (u64)got;
  }
  *out_b = d->inbuf[d->in_pos++];
  return 0;
}

static int sfx_getbit(sfx_inflate_state *d, u32 *out_bit) {
  if (!d->bitcount) {
    u8 b = 0;
    if (sfx_next_byte(d, &b) != 0) return -1;
    d->tag = b;
    d->bitcount = 8;
  }
  *out_bit = d->tag & 1u;
  d->tag >>= 1;
  d->bitcount--;
  return 0;
}

static int sfx_read_bits(sfx_inflate_state *d, u32 num, u32 base, u32 *out_val) {
  u32 val = 0;
  for (u32 i = 0; i < num; i++) {
    u32 b = 0;
    if (sfx_getbit(d, &b) != 0) return -1;
    val |= (b << i);
  }
  *out_val = val + base;
  return 0;
}

static void sfx_build_tree(sfx_tree *t, const u8 *lengths, u32 num) {
  u16 offs[16];
  for (int i = 0; i < 16; i++) t->table[i] = 0;
  for (u32 i = 0; i < num; i++) {
    if (lengths[i] < 16) t->table[lengths[i]]++;
  }
  t->table[0] = 0;
  u32 sum = 0;
  for (int i = 0; i < 16; i++) {
    offs[i] = (u16)sum;
    sum += t->table[i];
  }
  for (u32 i = 0; i < num; i++) {
    if (lengths[i]) {
      t->trans[offs[lengths[i]]++] = (u16)i;
    }
  }
}

static void sfx_build_fixed_trees(sfx_tree *lt, sfx_tree *dt) {
  u8 lengths[288];
  for (int i = 0; i < 144; i++) lengths[i] = 8;
  for (int i = 144; i < 256; i++) lengths[i] = 9;
  for (int i = 256; i < 280; i++) lengths[i] = 7;
  for (int i = 280; i < 288; i++) lengths[i] = 8;
  sfx_build_tree(lt, lengths, 288);
  for (int i = 0; i < 32; i++) lengths[i] = 5;
  sfx_build_tree(dt, lengths, 32);
}

static int sfx_decode_symbol(sfx_inflate_state *d, const sfx_tree *t, u32 *out_sym) {
  int sum = 0, cur = 0, len = 0;
  do {
    u32 b = 0;
    if (sfx_getbit(d, &b) != 0) return -1;
    cur = 2 * cur + (int)b;
    len++;
    if (len >= 16) return -1;
    sum += t->table[len];
    cur -= t->table[len];
  } while (cur >= 0);
  int idx = sum + cur;
  if (idx < 0 || idx >= 288) return -1;
  *out_sym = t->trans[idx];
  return 0;
}

static int sfx_decode_dynamic_trees(sfx_inflate_state *d, sfx_tree *lt, sfx_tree *dt) {
  static const u8 clcidx[19] = {16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15};
  sfx_tree code_tree;
  u8 lengths[288 + 32];
  u32 hlit = 0, hdist = 0, hclen = 0;
  if (sfx_read_bits(d, 5, 257, &hlit) != 0) return -1;
  if (sfx_read_bits(d, 5, 1, &hdist) != 0) return -1;
  if (sfx_read_bits(d, 4, 4, &hclen) != 0) return -1;
  if (hlit > 286 || hdist > 30) return -1;

  for (int i = 0; i < 19; i++) lengths[i] = 0;
  for (u32 i = 0; i < hclen; i++) {
    u32 clen = 0;
    if (sfx_read_bits(d, 3, 0, &clen) != 0) return -1;
    lengths[clcidx[i]] = (u8)clen;
  }
  sfx_build_tree(&code_tree, lengths, 19);

  u32 total = hlit + hdist;
  u32 num = 0;
  while (num < total) {
    u32 sym = 0;
    if (sfx_decode_symbol(d, &code_tree, &sym) != 0) return -1;
    if (sym < 16) {
      lengths[num++] = (u8)sym;
    } else if (sym == 16) {
      if (num == 0) return -1;
      u8 prev = lengths[num - 1];
      u32 rep = 0;
      if (sfx_read_bits(d, 2, 3, &rep) != 0 || num + rep > total) return -1;
      for (u32 k = 0; k < rep; k++) lengths[num++] = prev;
    } else if (sym == 17) {
      u32 rep = 0;
      if (sfx_read_bits(d, 3, 3, &rep) != 0 || num + rep > total) return -1;
      for (u32 k = 0; k < rep; k++) lengths[num++] = 0;
    } else if (sym == 18) {
      u32 rep = 0;
      if (sfx_read_bits(d, 7, 11, &rep) != 0 || num + rep > total) return -1;
      for (u32 k = 0; k < rep; k++) lengths[num++] = 0;
    } else {
      return -1;
    }
  }
  sfx_build_tree(lt, lengths, hlit);
  sfx_build_tree(dt, lengths + hlit, hdist);
  return 0;
}

static int sfx_emit_byte(sfx_inflate_state *d, u8 b) {
  if (d->out_total >= d->out_limit) return -1;
  d->dict[d->dict_pos++] = b;
  d->out_total++;
  if (d->dict_pos == SFX_DICT_SIZE) {
    if (d->flush(d->flush_ctx, d->dict, SFX_DICT_SIZE) != 0) return -2;
    d->dict_pos = 0;
  }
  return 0;
}

static int sfx_inflate_block_data(sfx_inflate_state *d, const sfx_tree *lt, const sfx_tree *dt) {
  static const u8 length_bits[30] = {0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,6};
  static const u16 length_base[30] = {3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258,323};
  static const u8 dist_bits[30] = {0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13};
  static const u16 dist_base[30] = {1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577};

  for (;;) {
    u32 sym = 0;
    if (sfx_decode_symbol(d, lt, &sym) != 0) return -1;
    if (sym == 256) return 0;
    if (sym < 256) {
      int rc = sfx_emit_byte(d, (u8)sym);
      if (rc != 0) return rc;
    } else {
      sym -= 257;
      if (sym >= 29) return -1;
      u32 length = 0;
      if (sfx_read_bits(d, length_bits[sym], length_base[sym], &length) != 0) return -1;
      u32 dsym = 0;
      if (sfx_decode_symbol(d, dt, &dsym) != 0 || dsym >= 30) return -1;
      u32 offs = 0;
      if (sfx_read_bits(d, dist_bits[dsym], dist_base[dsym], &offs) != 0) return -1;
      if (offs == 0 || offs > SFX_DICT_SIZE || (u64)offs > d->out_total) return -1;
      for (u32 i = 0; i < length; i++) {
        u8 b = d->dict[(d->dict_pos - offs) & (SFX_DICT_SIZE - 1u)];
        int rc = sfx_emit_byte(d, b);
        if (rc != 0) return rc;
      }
    }
  }
}

static int sfx_inflate_stream(
  sfx_read_fn read_src,
  void *read_ctx,
  u64 comp_len,
  u64 expected_uncomp_len,
  u8 *inbuf_64k,
  u8 *dict_32k,
  sfx_flush_fn flush,
  void *flush_ctx
) {
  sfx_inflate_state st;
  st.read_src = read_src;
  st.read_ctx = read_ctx;
  st.comp_remaining = comp_len;
  st.inbuf = inbuf_64k;
  st.in_pos = 0;
  st.in_len = 0;
  st.tag = 0;
  st.bitcount = 0;
  st.dict = dict_32k;
  st.dict_pos = 0;
  st.out_total = 0;
  st.out_limit = expected_uncomp_len;
  st.flush = flush;
  st.flush_ctx = flush_ctx;

  u32 bfinal = 0;
  do {
    if (sfx_getbit(&st, &bfinal) != 0) return -1;
    u32 btype = 0;
    if (sfx_read_bits(&st, 2, 0, &btype) != 0) return -1;
    if (btype == 0) {
      st.tag = 0;
      st.bitcount = 0;
      u8 hdr[4];
      for (int i = 0; i < 4; i++) {
        if (sfx_next_byte(&st, &hdr[i]) != 0) return -1;
      }
      u32 len = (u32)hdr[0] | ((u32)hdr[1] << 8);
      u32 inv = (u32)hdr[2] | ((u32)hdr[3] << 8);
      if (len != (~inv & 0xFFFFu)) return -1;
      for (u32 i = 0; i < len; i++) {
        u8 b = 0;
        if (sfx_next_byte(&st, &b) != 0) return -1;
        int rc = sfx_emit_byte(&st, b);
        if (rc != 0) return rc;
      }
    } else if (btype == 1) {
      sfx_build_fixed_trees(&st.ltree, &st.dtree);
      int rc = sfx_inflate_block_data(&st, &st.ltree, &st.dtree);
      if (rc != 0) return rc;
    } else if (btype == 2) {
      if (sfx_decode_dynamic_trees(&st, &st.ltree, &st.dtree) != 0) return -1;
      int rc = sfx_inflate_block_data(&st, &st.ltree, &st.dtree);
      if (rc != 0) return rc;
    } else {
      return -1;
    }
  } while (!bfinal);

  /* Drain any padding bytes in current compressed stream if caller reads sequentially */
  while (st.comp_remaining > 0) {
    u32 chunk = st.comp_remaining > SFX_INBUF_SIZE ? SFX_INBUF_SIZE : (u32)st.comp_remaining;
    int got = st.read_src(st.read_ctx, st.inbuf, chunk);
    if (got <= 0) return -1;
    st.comp_remaining -= (u64)got;
  }

  if (st.dict_pos > 0) {
    if (st.flush(st.flush_ctx, st.dict, st.dict_pos) != 0) return -2;
    st.dict_pos = 0;
  }
  if (st.out_total != expected_uncomp_len) return -1;
  return 0;
}

/* 64-byte trailer appended at the very end of the Single-File Windows .exe */
#pragma pack(push, 1)
typedef struct {
  char magic[16];     /* "CODEX_SFX_V1\0\0\0\0" */
  char version[16];   /* e.g. "0.2.24\0..." */
  u64 stub_size;      /* Exact byte length of the pure Stub Launcher PE prefix */
  u64 payload_offset; /* Byte offset where SFX stream starts (== stub_size) */
  u64 payload_size;   /* Total byte length of SFX stream */
  u32 file_count;     /* Number of files packed in SFX stream */
  u32 trailer_crc32;  /* CRC-32 of bytes [0..59] of this trailer */
} codex_sfx_trailer;
#pragma pack(pop)

#endif
