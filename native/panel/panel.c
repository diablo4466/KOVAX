// KOVAX's own F10 menu and F9 panel. It draws over the finished picture of the engine's overlay and moves the places the mouse hits. Nothing of the game is touched.
// Part of the engine's work, so under the same licence: GPL-3.0-or-later.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdio.h>
#define STB_TRUETYPE_IMPLEMENTATION
#define STBTT_STATIC
#include "stb_truetype.h"
#include "data.h"
#ifdef _WIN32
#define API __declspec(dllexport)
#else
#define API
#endif
typedef uint8_t u8; typedef struct { float x, y, w, h; } R; typedef struct { const char *p; int n; } T; typedef struct { u8 r, g, b; } C;
enum { REG, BOLD, HEAD };
static const C WHITE = {255, 246, 252}, SOFT = {214, 192, 228}, DIM = {160, 134, 182}, PINK = {255, 46, 151}, HOT = {255, 120, 190}, VIO = {150, 60, 220}, NIGHT = {13, 6, 22}, OKC = {63, 224, 176}, WARN = {255, 186, 92}, BAD = {255, 92, 108};
static volatile int lock_; static stbtt_fontinfo font[3]; static int ready;
static void in(void) { while (__sync_lock_test_and_set(&lock_, 1)) ; if (!ready) { const u8 *f[3] = {F_REG, F_BOLD, F_HEAD}; for (int i = 0; i < 3; i++) stbtt_InitFont(&font[i], f[i], 0); ready = 1; } }
static void out(void) { __sync_lock_release(&lock_); }
// ---- reading what the engine keeps
#define AT(t, p, o) (*(const t *)((const u8 *)(p) + (o)))
static T str(const void *p, int o) { int64_t cap = AT(int64_t, p, o); T t = {0, 0}; if (cap < 0) return t; int64_t n = AT(int64_t, p, o + 16); t.p = AT(const char *, p, o + 8); t.n = n < 0 || n > 2000 ? 0 : (int)n; return t; }
static int optf(const void *p, int o, float *v) { if (!(AT(uint32_t, p, o) & 1)) return 0; *v = AT(float, p, o + 4); return isfinite(*v); }
static T lit(const char *s) { T t = {s, (int)strlen(s)}; return t; }
static int same(T a, const char *s) { return a.n == (int)strlen(s) && !memcmp(a.p, s, a.n); }
// ---- drawing: premultiplied colours
static u8 *px; static int W, H;
static inline void dot(int x, int y, C c, float a) { if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return; if (a > 1) a = 1; u8 *q = px + 4 * ((size_t)y * W + x); float k = 1 - a; q[0] = (u8)(c.r * a + q[0] * k + .5f); q[1] = (u8)(c.g * a + q[1] * k + .5f); q[2] = (u8)(c.b * a + q[2] * k + .5f); q[3] = (u8)(255 * a + q[3] * k + .5f); }
static C mix(C a, C b, float t) { if (t < 0) t = 0; if (t > 1) t = 1; C c = {(u8)(a.r + (b.r - a.r) * t), (u8)(a.g + (b.g - a.g) * t), (u8)(a.b + (b.b - a.b) * t)}; return c; }
static float cover(float px_, float py, R r, float rad) { float hx = r.w / 2, hy = r.h / 2, qx = fabsf(px_ - r.x - hx) - hx + rad, qy = fabsf(py - r.y - hy) - hy + rad, ax = qx > 0 ? qx : 0, ay = qy > 0 ? qy : 0, in_ = qx > qy ? qx : qy; return sqrtf(ax * ax + ay * ay) + (in_ < 0 ? in_ : 0) - rad; }
// a filled shape from colour a to b (across: left to right), slant: a leaning slab
static void fill(R r, float rad, C a, C b, int across, float al, float slant) {
  int y0 = (int)floorf(r.y) - 1, y1 = (int)ceilf(r.y + r.h) + 1, x0 = (int)floorf(r.x - fabsf(slant)) - 1, x1 = (int)ceilf(r.x + r.w + fabsf(slant)) + 1; if (y0 < 0) y0 = 0; if (x0 < 0) x0 = 0; if (y1 > H) y1 = H; if (x1 > W) x1 = W;
  for (int y = y0; y < y1; y++) { float off = slant ? slant * ((r.y + r.h / 2 - y - .5f) / r.h) : 0; C line = mix(a, b, (y + .5f - r.y) / r.h); for (int x = x0; x < x1; x++) { float d = cover(x + .5f - off, y + .5f, r, rad), v = .5f - d; if (v <= 0) continue; if (v > 1) v = 1; dot(x, y, across ? mix(a, b, (x + .5f - r.x) / r.w) : line, v * al); } } }
static void edge(R r, float rad, float t, C c, float al) { int y0 = (int)r.y - 1, y1 = (int)(r.y + r.h) + 2, x0 = (int)r.x - 1, x1 = (int)(r.x + r.w) + 2; for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) { float d = fabsf(cover(x + .5f, y + .5f, r, rad) + t / 2), v = t / 2 + .5f - d; if (v > 0) dot(x, y, c, (v > 1 ? 1 : v) * al); if (d > t + 3 && x > r.x + rad + 2 && x < r.x + r.w - rad - 3 && y > r.y + rad + 2 && y < r.y + r.h - rad - 3) x = (int)(r.x + r.w - rad - 3); } }
static void glow(R r, float rad, float size, C c, float al) { int y0 = (int)(r.y - size), y1 = (int)(r.y + r.h + size), x0 = (int)(r.x - size), x1 = (int)(r.x + r.w + size); for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) { float d = cover(x + .5f, y + .5f, r, rad); if (d <= 0 || d >= size) continue; float k = 1 - d / size; dot(x, y, c, k * k * al); } }
static void box(float x, float y, float w, float h, C c, float al) { R r = {x, y, w, h}; fill(r, 0, c, c, 0, al, 0); }
// ---- text
typedef struct { uint64_t key; int w, h, x, y; u8 *b; } G; static G glyphs[2048];
static int next(T *t) { if (t->n <= 0) return 0; const u8 *s = (const u8 *)t->p; int c = s[0], k = 1; if (c >= 0xF0 && t->n > 3) { c = (c & 7) << 18 | (s[1] & 63) << 12 | (s[2] & 63) << 6 | (s[3] & 63); k = 4; } else if (c >= 0xE0 && t->n > 2) { c = (c & 15) << 12 | (s[1] & 63) << 6 | (s[2] & 63); k = 3; } else if (c >= 0xC0 && t->n > 1) { c = (c & 31) << 6 | (s[1] & 63); k = 2; } t->p += k; t->n -= k; if (c == 0x2192) c = '>'; if (c == 0x2014 || c == 0x2013 || c == 0x2212) c = '-'; if (c == 0x2019) c = '\''; return c ? c : ' '; }
static float width(int f, float s, T t) { float k = stbtt_ScaleForPixelHeight(&font[f], s * 1.3f), w = 0; int c, a, l; while ((c = next(&t))) { stbtt_GetCodepointHMetrics(&font[f], c, &a, &l); w += a * k; } return w; }
static G *glyph(int f, float s, int c) { int q = (int)(s * 8 + .5f); uint64_t key = ((uint64_t)f << 40 | (uint64_t)q << 24 | (uint64_t)c) + 1; unsigned h = (unsigned)(key * 0x9E3779B97F4A7C15ull >> 53); G *g = &glyphs[h]; if (g->key == key) return g; if (g->b) free(g->b); float k = stbtt_ScaleForPixelHeight(&font[f], s * 1.3f); g->b = stbtt_GetCodepointBitmap(&font[f], k, k, c, &g->w, &g->h, &g->x, &g->y); g->key = key; return g; }
// y is the middle of the capitals. most: cut off with dots. al: 0 left, 1 right, 2 middle
static float text(int f, float s, float x, float y, T t, C c, float a, float most, int al) {
  if (t.n <= 0 || s < 4) return 0; float w = width(f, s, t), k = stbtt_ScaleForPixelHeight(&font[f], s * 1.3f); int cut = 0; if (most > 0 && w > most) { cut = 1; w = most; } if (al == 1) x -= w; if (al == 2) x -= w / 2; float dots = cut ? width(f, s, lit("...")) : 0, end = x + most - dots, base = y + s * .36f; int ch, ad, l; x = roundf(x); base = roundf(base); float at = x; int tail = 0;
  while (1) { if (!(ch = next(&t))) break; stbtt_GetCodepointHMetrics(&font[f], ch, &ad, &l); if (cut && !tail && at + ad * k > end) { t = lit("..."); tail = 1; continue; } G *g = glyph(f, s, ch); int gx = (int)roundf(at) + g->x, gy = (int)base + g->y; if (g->b) for (int j = 0; j < g->h; j++) for (int i = 0; i < g->w; i++) { u8 v = g->b[j * g->w + i]; if (v) dot(gx + i, gy + j, c, v / 255.f * a); } at += ad * k; } return at - x; }
// in lines, returns how many
static int wrap(int f, float s, float x, float y, float w, float lh, int most, T t, C c) { int n = 0; while (t.n > 0 && n < most) { while (t.n && *t.p == ' ') { t.p++; t.n--; } int best = 0; for (int i = 1; i <= t.n; i++) if (i == t.n || t.p[i] == ' ') { T q = {t.p, i}; if (width(f, s, q) > w) break; best = i; } if (!best) best = t.n; T q = {t.p, n == most - 1 ? t.n : best}; text(f, s, x, y + n * lh, q, c, 1, w, 0); t.p += q.n; t.n -= q.n; n++; } return n; }
static T upper(T t, char *b, int z) { int n = t.n < z ? t.n : z; for (int i = 0; i < n; i++) b[i] = t.p[i] >= 'a' && t.p[i] <= 'z' ? t.p[i] - 32 : t.p[i]; T q = {b, n}; return q; }
static void logo(float x, float y, float w, float al) { float k = LOGO_W / w; int ow = (int)w, oh = (int)(LOGO_H / k); for (int j = 0; j < oh; j++) for (int i = 0; i < ow; i++) { int x0 = (int)(i * k), x1 = (int)((i + 1) * k), y0 = (int)(j * k), y1 = (int)((j + 1) * k); if (x1 <= x0) x1 = x0 + 1; if (y1 <= y0) y1 = y0 + 1; float r = 0, g = 0, b = 0, a = 0; int n = 0; for (int v = y0; v < y1 && v < LOGO_H; v++) for (int u = x0; u < x1 && u < LOGO_W; u++) { const u8 *q = LOGO + 4 * (v * LOGO_W + u); float z = q[3]; r += q[0] * z; g += q[1] * z; b += q[2] * z; a += z; n++; } if (a > 0) { C c = {(u8)(r / a), (u8)(g / a), (u8)(b / a)}; float hot = .82f; c = mix(c, (C){255, 30, 160}, 1 - hot); dot((int)x + i, (int)y + j, c, a / n / 255 * al); } } }
static void sun(float cx, float cy, float rad, float al) { for (int y = (int)(cy - rad); y < cy; y++) for (int x = (int)(cx - rad); x < cx + rad; x++) { float dx = x + .5f - cx, dy = y + .5f - cy, d = rad - sqrtf(dx * dx + dy * dy); if (d <= 0) continue; float t = (y - cy + rad) / rad; if (t > .35f && fmodf(t * 9, 1) < (t - .2f) * .55f) continue; dot(x, y, mix(HOT, VIO, t), (d > 1 ? 1 : d) * al); } }
static int canvas(void *cv) { px = (u8 *)AT(void *, cv, 8); int64_t n = AT(int64_t, cv, 16); W = AT(int, cv, 0x30); H = AT(int, cv, 0x34); return px && W > 60 && H > 40 && W < 9000 && H < 9000 && n == (int64_t)W * H; }


// ==== F10. 1260 x 888, scaled
#define SW 1260.f
#define SHH 888.f
#define TOP 128.f
#define STEP 39.6f
#define ROWX 236.f
#define ROWW 556.f
#define RX 818.f
#define RW 418.f
typedef struct { u8 *l; float s; R sh; } L;
static L lay(void *l) { L q = {(u8 *)l, AT(float, l, 0x890), AT(R, l, 0x800)}; return q; }
static int count(const void *p, int size) { int64_t n = AT(int64_t, p, size - 8); return n < 0 || n > 16 ? 0 : (int)n; }
static R at(L q, float x, float y, float w, float h) { R r = {q.sh.x + x * q.s, q.sh.y + y * q.s, w * q.s, h * q.s}; return r; }
static R rowR(L q, int i) { return at(q, ROWX, TOP + i * STEP, ROWW, STEP - 2.4f); }
static R togR(L q, R r) { R t = {r.x + r.w - 82 * q.s, r.y + r.h / 2 - 12 * q.s, 56 * q.s, 24 * q.s}; return t; }
static T tabName(const void *m, int i) { const u8 *tp = AT(const u8 *, m, 0x18); T t = str(tp + i * 24, 0); return same(t, "Untested") ? lit("Experimental") : t; }
static int tabs(const void *m) { int64_t n = AT(int64_t, m, 0x20); return n < 0 || n > 9 || !AT(const u8 *, m, 0x18) ? 0 : (int)n; }
// the same pages stand on the left and along the top, both can be pressed
static R sideR(L q, int i) { return at(q, 9, TOP + 8 + i * 63, 205, 60); }
static R topR(L q, const void *m, int i) { int n = tabs(m); float w[9], all = 0; char u[64]; for (int k = 0; k < n; k++) { w[k] = width(HEAD, 17, upper(tabName(m, k), u, 63)) + 44; all += w[k]; } float x = 238 + (1040 - 238 - all) / 2; for (int k = 0; k < i; k++) x += w[k]; return at(q, x, 26, w[i], 56); }
API void KovaxLayout(void *l, const void *model) {
  if (!l || !model || AT(uint32_t, l, 0) > 1) return; L q = lay(l); if (!(q.s > .2f && q.s < 4)) return; in();
  // a taller window than the engine's own, always inside the picture
  float ow = AT(uint32_t, l, 0x894) + 2 * AT(float, l, 0x89c), oh = AT(uint32_t, l, 0x898) + 2 * AT(float, l, 0x8a0), s = oh / 1080, k = oh * .955f / (SHH + 48); if (s > k) s = k; k = ow * .955f / (SW + 48); if (s > k) s = k; if (s < .35f) s = .35f; if (s > 2.25f) s = 2.25f; float pad = roundf(24 * s), w = roundf(SW * s), h = roundf(SHH * s); uint32_t cw = (uint32_t)(w + 2 * pad), ch = (uint32_t)(h + 2 * pad); if (cw > ow) cw = (uint32_t)ow; if (ch > oh) ch = (uint32_t)oh;
  *(float *)(q.l + 0x890) = s; *(uint32_t *)(q.l + 0x894) = cw; *(uint32_t *)(q.l + 0x898) = ch; *(float *)(q.l + 0x89c) = floorf((ow - cw) / 2); *(float *)(q.l + 0x8a0) = floorf((oh - ch) / 2); R sh = {pad, pad, w, h}; *(R *)(q.l + 0x800) = sh; q = lay(l);
  int n = count(q.l + 0x490, 0x110); if (n == 4 && tabs(model) == 4) { *(int64_t *)(q.l + 0x490 + 0x108) = 8; for (int i = 0; i < 4; i++) *(R *)(q.l + 0x494 + (4 + i) * 16) = topR(q, model, i); } for (int i = 0; i < n && i < 9; i++) *(R *)(q.l + 0x494 + i * 16) = sideR(q, i);
  n = count(q.l + 0x5a0, 0x110); for (int i = 0; i < n; i++) *(R *)(q.l + 0x5a4 + i * 16) = rowR(q, i);
  n = count(q.l + 0x6b0, 0x150); for (int i = 0; i < n; i++) if (*(uint32_t *)(q.l + 0x6b4 + i * 20)) *(R *)(q.l + 0x6b8 + i * 20) = togR(q, rowR(q, i));
  n = count(q.l, 0x490); for (int i = 0; i < n; i++) { u8 *b = q.l + 8 + i * 0x48; int64_t j = AT(int64_t, b, 0x30); if (j < 0 || j > 15) continue; R r = rowR(q, (int)j), t = {r.x + 208 * s, r.y + r.h / 2 - 3 * s, 176 * s, 6 * s}, z = {r.x + r.w - 80 * s, r.y + r.h / 2 - 12 * s, 62 * s, 24 * s}; memcpy(b, &r, 16); memcpy(b + 16, &t, 16); memcpy(b + 32, &z, 16); } out();
}
static const C MAG = {255, 20, 147}, LINE = {150, 30, 140};
static C tone(const void *p, int o) { switch (AT(u8, p, o)) { case 0: case 1: return WHITE; case 2: return SOFT; case 3: return HOT; case 4: return WARN; case 5: return MAG; case 6: return WARN; default: { C c = {AT(u8, p, o + 1), AT(u8, p, o + 2), AT(u8, p, o + 3)}; return c; } } }
static void stroke(float x0, float y0, float x1, float y1, float t, C c, float a) { float dx = x1 - x0, dy = y1 - y0, ll = dx * dx + dy * dy; int ax = (int)((x0 < x1 ? x0 : x1) - t - 1), bx = (int)((x0 > x1 ? x0 : x1) + t + 2), ay = (int)((y0 < y1 ? y0 : y1) - t - 1), by = (int)((y0 > y1 ? y0 : y1) + t + 2); for (int y = ay; y < by; y++) for (int x = ax; x < bx; x++) { float px_ = x + .5f - x0, py = y + .5f - y0, u = ll > 0 ? (px_ * dx + py * dy) / ll : 0; if (u < 0) u = 0; if (u > 1) u = 1; float ex = px_ - u * dx, ey = py - u * dy, d = t / 2 + .5f - sqrtf(ex * ex + ey * ey); if (d > 0) dot(x, y, c, (d > 1 ? 1 : d) * a); } }
static void chev(float x, float y, float s, int right, C c) { float d = right ? 1 : -1; stroke(x - d * 3.5f * s, y - 7 * s, x + d * 3.5f * s, y, 3.2f * s, c, 1); stroke(x + d * 3.5f * s, y, x - d * 3.5f * s, y + 7 * s, 3.2f * s, c, 1); }
static void sky(R r, float rad) { for (int y = (int)r.y; y < r.y + r.h; y++) for (int x = (int)r.x; x < r.x + r.w; x++) { float d = cover(x + .5f, y + .5f, r, rad), v = .5f - d; if (v <= 0) continue; float u = (x + .5f - r.x) / r.w * (SKY_W - 1.01f), w = (y + .5f - r.y) / r.h * (SKY_H - 1.01f); if (u < 0) u = 0; if (w < 0) w = 0; if (u > SKY_W - 1.02f) u = SKY_W - 1.02f; if (w > SKY_H - 1.02f) w = SKY_H - 1.02f; int a = (int)u, b = (int)w; float fu = u - a, fw = w - b; const u8 *p = SKY + 3 * (b * SKY_W + a), *q = p + 3 * SKY_W; float c[3]; for (int i = 0; i < 3; i++) c[i] = (p[i] * (1 - fu) + p[i + 3] * fu) * (1 - fw) + (q[i] * (1 - fu) + q[i + 3] * fu) * fw; C k = {(u8)c[0], (u8)c[1], (u8)c[2]}; dot(x, y, k, v > 1 ? 1 : v); } }
static T cap(T t, char *b, int z) { int n = t.n < z ? t.n : z; memcpy(b, t.p, n); if (n && b[0] >= 'a' && b[0] <= 'z' && !(n > 1 && b[1] >= '0' && b[1] <= '9')) b[0] -= 32; T q = {b, n}; return q; }
// what a setting usually costs, in general. Only for settings where that is known
static const char *cost(T n) { static const char *k[][2] = {{"Max Ray Tracing", "Very high"}, {"Upscaler mode", "High"}, {"Ray Reconstruction", "Medium"}, {"Frame generation", "Low - Medium"}, {"Texture detail", "Video memory"}, {"Draw distance scale", "High"}, {"Crowd density", "Medium, processor"}, {"Traffic density", "Medium, processor"}, {"NVIDIA Reflex", "Low"}, {"Motion blur", "Low"}, {"Depth of field", "Low"}, {"Vignette", "Very low"}, {"Heat haze", "Very low"}, {"Window mode", "None"}, {"Gamma", "None"}}; for (unsigned i = 0; i < sizeof k / sizeof *k; i++) if (same(n, k[i][0])) return k[i][1]; return 0; }
API void KovaxMenu(void *cv, const void *m, const void *l) {
  if (!cv || !m || !l) return; in(); if (!canvas(cv)) { out(); return; } L q = lay((void *)l); float s = q.s; R sh = q.sh; if (!(s > .2f && s < 4)) { out(); return; } char buf[128], u[128];
  R low = at(q, 20, 690, 1220, 124), pic = at(q, RX, TOP, RW, 220);
  static u8 *kept; static int kw_, kh_; static float ks_; size_t all_ = (size_t)W * H * 4;
  if (kept && kw_ == W && kh_ == H && ks_ == s) memcpy(px, kept, all_); else {
    memset(px, 0, all_); glow(sh, 10 * s, 20 * s, (C){150, 20, 130}, .5f); fill(sh, 10 * s, (C){34, 8, 52}, (C){16, 4, 28}, 0, .965f, 0); logo(sh.x + 20 * s, sh.y + 14 * s, 172 * s, 1); box(sh.x, sh.y + 104 * s, sh.w, 1.4f * s, LINE, .7f); box(sh.x, sh.y + 828 * s, sh.w, 1.4f * s, LINE, .7f);
    { R z = at(q, ROWX - 4, TOP - 4, ROWW + 8, 14 * STEP + 6); fill(z, 6 * s, (C){44, 14, 66}, (C){30, 8, 48}, 0, .55f, 0); } sky(pic, 6 * s); edge(pic, 6 * s, 1.6f * s, (C){200, 60, 210}, .9f);
    fill(low, 7 * s, (C){44, 10, 66}, (C){28, 6, 46}, 0, .9f, 0); edge(low, 7 * s, 1.3f * s, LINE, .8f); { R z = {low.x, low.y + 3 * s, 5 * s, low.h - 6 * s}; fill(z, 2 * s, MAG, MAG, 0, 1, 0); } box(low.x + 800 * s, low.y + 16 * s, 1.4f * s, low.h - 32 * s, LINE, .9f);
    edge(sh, 10 * s, 2 * s, (C){226, 30, 170}, .95f); free(kept); kept = malloc(all_); if (kept) { memcpy(kept, px, all_); kw_ = W; kh_ = H; ks_ = s; } }
  // pages, left and top
  int tn = tabs(m); int64_t act = AT(int64_t, m, 0x170), hov = AT(uint64_t, m, 0) & 1 ? AT(int64_t, m, 8) : -1; T here = lit("Settings");
  for (int i = 0; i < tn; i++) { T n = tabName(m, i); if (i == act) here = n; T c = upper(n, u, 63); R r = sideR(q, i); if (i == act) { fill(r, 3 * s, MAG, (C){92, 22, 140}, 1, 1, 0); box(r.x, r.y, 6 * s, r.h, WHITE, 1); } else { if (i == hov) box(r.x, r.y, r.w, r.h, WHITE, .08f); if (i != act - 1) box(r.x + 22 * s, r.y + r.h + s, r.w - 30 * s, s, LINE, .4f); } text(BOLD, 18 * s, r.x + 25 * s, r.y + r.h / 2, c, i == act ? WHITE : SOFT, 1, r.w - 34 * s, 0);
    if (tn == 4) { R t = topR(q, m, i); text(HEAD, 17 * s, t.x + t.w / 2, t.y + t.h / 2, c, i == act ? WHITE : SOFT, 1, 0, 2); if (i == act) { R z = {t.x + 18 * s, t.y + t.h - 7 * s, t.w - 36 * s, 6 * s}; glow(z, 3 * s, 7 * s, MAG, .5f); fill(z, 3 * s, MAG, MAG, 0, 1, 0); } } }
  const u8 *t = (const u8 *)m + 0xd0; float v, b; { float x = sh.x + sh.w - 28 * s, y = sh.y + 54 * s; if (optf(t, 0x80, &v)) { snprintf(buf, 40, "%.1f ms", v); x -= text(REG, 17 * s, x, y, lit(buf), SOFT, 1, 0, 1) + 18 * s; } if (optf(t, 0x78, &v)) { x -= text(HEAD, 13 * s, x, y + 3 * s, lit("FPS"), MAG, 1, 0, 1) + 9 * s; snprintf(buf, 40, "%.0f", v); text(HEAD, 27 * s, x, y, lit(buf), WHITE, 1, 0, 1); } }
  // the settings
  const u8 *rp = AT(const u8 *, m, 0x48); int64_t rn = AT(int64_t, m, 0x50); if (!rp || rn < 0) rn = 0; if (rn > 14) rn = 14; const u8 *sel = 0; C grey = {120, 96, 140};
  for (int i = 0; i < rn; i++) {
    const u8 *w = rp + i * 0x60; R r = rowR(q, i); int on = AT(u8, w, 0x5c), hv = AT(u8, w, 0x5d); float cy = r.y + r.h / 2, xl = r.x + 272 * s, xr = r.x + r.w - 30 * s, xm = (xl + xr) / 2; C arrow = on ? WHITE : MAG; if (on) { sel = w; glow(r, 3 * s, 7 * s, MAG, .35f); fill(r, 3 * s, MAG, (C){82, 20, 136}, 1, 1, 0); box(r.x, r.y - s, 6 * s, r.h + 2 * s, WHITE, 1); } else if (hv) fill(r, 3 * s, WHITE, WHITE, 0, .1f, 0); else if (i % 2 == 0) fill(r, 3 * s, WHITE, WHITE, 0, .045f, 0);
    uint64_t k = AT(uint64_t, w, 0x30); int kind = k >> 63 ? (int)(k & 7) : 3, late = AT(u8, w, 0x58) == 6; text(on ? BOLD : REG, 18 * s, r.x + 24 * s, cy, str(w, 0), WHITE, 1, (kind == 3 ? 178 : 236) * s, 0);
    if (kind == 0) { int o = AT(u8, w, 0x38); R g = togR(q, r); if (o) fill(g, 12 * s, on ? WHITE : MAG, on ? WHITE : (C){255, 60, 175}, 1, 1, 0); else fill(g, 12 * s, (C){74, 48, 96}, (C){74, 48, 96}, 0, 1, 0); R kn = {o ? g.x + g.w - 22 * s : g.x + 2 * s, g.y + 2 * s, 20 * s, 20 * s}; C kc = o ? on ? MAG : WHITE : (C){178, 158, 200}; fill(kn, 10 * s, kc, kc, 0, 1, 0); text(REG, 17 * s, g.x - 18 * s, cy, lit(o ? "ON" : "OFF"), o ? WHITE : SOFT, 1, 0, 1); }
    else if (kind == 3) { float f = AT(float, w, 0x48); if (!(f >= 0)) f = 0; if (f > 1) f = 1; R g = {r.x + 208 * s, cy - 3 * s, 176 * s, 6 * s}, z = g, kn = {g.x + g.w * f - 8 * s, cy - 8 * s, 16 * s, 16 * s}, re = {r.x + r.w - 80 * s, cy - 12 * s, 62 * s, 24 * s}; fill(g, 3 * s, (C){74, 48, 96}, (C){74, 48, 96}, 0, 1, 0); z.w *= f; if (z.w > 2) fill(z, 3 * s, on ? WHITE : MAG, on ? WHITE : MAG, 0, 1, 0); fill(kn, 8 * s, WHITE, WHITE, 0, 1, 0); text(BOLD, 16 * s, g.x + g.w + 46 * s, cy, str(w, 0x30), WHITE, 1, 74 * s, 2); int can = AT(u8, w, 0x52); edge(re, 5 * s, 1.4f * s, can ? on ? WHITE : MAG : grey, can ? 1 : .6f); text(BOLD, 13 * s, re.x + re.w / 2, cy, lit("Reset"), can ? WHITE : grey, 1, 0, 2); }
    else if (kind == 4) { T vv = str(w, 0x38); snprintf(buf, 90, "%.*s, set in KOVAX", vv.n > 40 ? 40 : vv.n, vv.p); text(REG, 16 * s, xm, cy, lit(buf), WARN, 1, 250 * s, 2); }
    else if (kind == 5) text(BOLD, 16 * s, xm, cy, str(w, 0x38), OKC, 1, 260 * s, 2);
    else { T vv = cap(str(w, 0x38), u, 120); if (kind == 2) { R g = {xl - 18 * s, r.y + 4 * s, xr - xl + 36 * s, r.h - 8 * s}; fill(g, 5 * s, (C){20, 6, 34}, (C){20, 6, 34}, 0, .5f, 0); } chev(xl, cy, s, 0, arrow); chev(xr, cy, s, 1, arrow); text(kind == 2 ? BOLD : REG, 18 * s, xm, cy, vv, WHITE, 1, xr - xl - 34 * s, 2); }
    if (late && !on) { R g = {r.x + 10 * s, cy - 3 * s, 6 * s, 6 * s}; fill(g, 3 * s, WARN, WARN, 0, 1, 0); }
  }
  int64_t cur = AT(int64_t, m, 0x178), all = AT(int64_t, m, 0x180), first = AT(int64_t, m, 0x188); if (all > 14 && first >= 0) { R g = at(q, ROWX + ROWW + 9, TOP, 5, 14 * STEP), z = g; fill(g, 2 * s, WHITE, WHITE, 0, .12f, 0); z.y += g.h * first / all; z.h = g.h * 14 / all; fill(z, 2 * s, MAG, (C){160, 40, 200}, 0, 1, 0); }
  // the chosen one, beside the list
  T name = sel ? str(sel, 0) : here, about = str(m, 0x58), eff = str(m, 0x70), note = str(m, 0x88); float x = pic.x + 14 * s, y = pic.y + pic.h + 32 * s, mw = pic.w - 28 * s; text(BOLD, 21 * s, x, y, name, MAG, 1, mw, 0); y += 31 * s; int nl = wrap(REG, 16.5f * s, x, y, mw, 24 * s, 5, about, WHITE); y += nl * 24 * s + 2 * s; box(x, y, mw, 1.4f * s, LINE, .9f); y += 27 * s;
  if (sel) { float bottom = sh.y + 680 * s; int late = AT(u8, sel, 0x58) == 6, env = AT(u8, sel, 0x58) == 4; const char *co = cost(name); if (co && y + 30 * s < bottom) { for (int i = 0; i < 3; i++) box(x + 6 * s + i * 9 * s, y + 13 * s - (i + 1) * 7 * s, 7 * s, (i + 1) * 7 * s, MAG, 1); text(REG, 15.5f * s, x + 58 * s, y - 9 * s, lit("Performance impact:"), SOFT, 1, 0, 0); text(BOLD, 15.5f * s, x + 58 * s, y + 11 * s, lit(co), WHITE, 1, mw - 58 * s, 0); y += 50 * s; }
    if (y + 30 * s < bottom) { for (int a = 0; a < 300; a += 12) { if (a > 130 && a < 160) continue; float p0 = a * .0174533f, p1 = (a + 12) * .0174533f; stroke(x + 18 * s + cosf(p0) * 10 * s, y + 1 * s + sinf(p0) * 10 * s, x + 18 * s + cosf(p1) * 10 * s, y + 1 * s + sinf(p1) * 10 * s, 2.8f * s, late ? WARN : MAG, 1); } text(REG, 15.5f * s, x + 58 * s, y - 9 * s, lit("Requires restart:"), SOFT, 1, 0, 0); text(BOLD, 15.5f * s, x + 58 * s, y + 11 * s, lit(late ? "Yes, at the next start" : "No"), late ? WARN : WHITE, 1, mw - 58 * s, 0); y += 50 * s; }
    if (y + 30 * s < bottom) { stroke(x + 8 * s, y + 2 * s, x + 15 * s, y + 9 * s, 3.4f * s, OKC, 1); stroke(x + 15 * s, y + 9 * s, x + 28 * s, y - 8 * s, 3.4f * s, OKC, 1); uint64_t k = AT(uint64_t, sel, 0x30); int kind = k >> 63 ? (int)(k & 7) : 3; T now = kind == 0 ? lit(AT(u8, sel, 0x38) ? "On" : "Off") : cap(str(sel, kind == 3 ? 0x30 : 0x38), u, 120); text(REG, 15.5f * s, x + 58 * s, y - 9 * s, lit(env ? "Set in KOVAX to:" : "Set to:"), SOFT, 1, 0, 0); text(BOLD, 15.5f * s, x + 58 * s, y + 11 * s, now, WHITE, 1, mw - 58 * s, 0); } }
  // along the bottom
  x = low.x + 26 * s; text(BOLD, 19 * s, x, low.y + 26 * s, name, MAG, 1, 600 * s, 0); if (all > 0) { snprintf(buf, 60, "%d of %d", (int)cur, (int)all); text(REG, 15 * s, low.x + 780 * s, low.y + 26 * s, lit(buf), SOFT, 1, 0, 1); } if (note.n) wrap(REG, 15.5f * s, x, low.y + 53 * s, 750 * s, 20 * s, 2, note, tone(m, 0x194)); else wrap(REG, 15.5f * s, x, low.y + 53 * s, 750 * s, 20 * s, 2, about, WHITE); text(BOLD, 14.5f * s, x, low.y + 104 * s, eff, tone(m, 0x190), 1, 750 * s, 0);
  x = low.x + 824 * s; T li = str(m, 0xa0); text(REG, 15 * s, x, low.y + 25 * s, lit("What limits your FPS"), SOFT, 1, 0, 0); text(BOLD, 16 * s, x, low.y + 50 * s, li.n ? li : lit("Nothing"), li.n ? MAG : OKC, 1, 370 * s, 0); { static const int os[4] = {0x18, 0x30, 0x48, 0x60}; float bx = x; for (int i = 0; i < 4; i++) { T z = str(t, os[i]); if (!z.n) continue; float bw = width(BOLD, 13.5f * s, z) + 24 * s; if (bx + bw > low.x + low.w - 14 * s) break; R r = {bx, low.y + 74 * s, bw, 32 * s}; fill(r, 5 * s, (C){150, 24, 190}, (C){98, 22, 160}, 0, 1, 0); text(BOLD, 13.5f * s, bx + bw / 2, r.y + r.h / 2, z, WHITE, 1, 0, 2); bx += bw + 11 * s; } }
  // the keys, as they really are
  { float fy = sh.y + 858 * s, fx = sh.x + sh.w - 22 * s; const u8 *hp = AT(const u8 *, m, 0xc0); int64_t hn = AT(int64_t, m, 0xc8); if (!hp || hn < 0 || hn > 12) hn = 0; for (int i = (int)hn - 1; i >= 0; i--) { T k = str(hp + i * 48, 0), a = str(hp + i * 48, 24); a = cap(a, u, 60); float kw = width(BOLD, 14 * s, k), aw = width(REG, 15.5f * s, a), bw = kw + aw + 40 * s; if (fx - bw < sh.x + 180 * s) break; fx -= bw; R r = {fx, fy - 18 * s, bw, 36 * s}; fill(r, 6 * s, (C){44, 12, 66}, (C){30, 8, 48}, 0, .8f, 0); edge(r, 6 * s, 1.4f * s, (C){176, 40, 170}, .9f); text(BOLD, 14 * s, fx + 14 * s, fy, k, MAG, 1, 0, 0); text(REG, 15.5f * s, fx + 26 * s + kw, fy, a, WHITE, 1, 0, 0); fx -= 12 * s; } R d = {sh.x + 24 * s, fy - 5 * s, 10 * s, 10 * s}; fill(d, 5 * s, MAG, MAG, 0, 1, 0); text(REG, 15 * s, sh.x + 44 * s, fy, lit("KOVAX, made by SunsetX"), SOFT, 1, 0, 0); (void)b; }
  out();
}

// ==== F9
static const C BLUE = {110, 170, 255};
static void graph(const void *p, R r, float s) {
  const float *v = AT(const float *, p, 0x270); int64_t n = AT(int64_t, p, 0x278); float base = r.y + r.h; box(r.x, base, r.w, 1.2f * s, LINE, .9f); if (!v || n < 2 || n > 100000) return; int k = n > 120 ? 120 : (int)n; v += n - k; float top = 33.4f, big = 0; for (int i = 0; i < k; i++) if (isfinite(v[i]) && v[i] > big) big = v[i]; if (big > top) top = big > 100 ? 100 : big; if (big < 16.7f) top = 16.7f; float px0 = 0, py0 = 0; int a0 = (int)r.x, a1 = (int)(r.x + r.w);
  for (int x = a0; x < a1; x++) { float u = (x - r.x) / r.w * (k - 1); int i = (int)u; if (i > k - 2) i = k - 2; float f = u - i, z = v[i] * (1 - f) + v[i + 1] * f; if (!isfinite(z)) z = 0; float h = z / top; if (h > 1) h = 1; float y = base - h * r.h; for (int yy = (int)y; yy < base; yy++) dot(x, yy, BLUE, .28f * (1 - (yy - y) / (r.h + 1)) + .04f); if (x > a0) stroke(px0, py0, x, y, 1.8f * s, BLUE, .8f); px0 = x; py0 = y; }
  char b[20]; snprintf(b, 20, "%.0f ms", top); text(REG, 10.5f * s, r.x + r.w, r.y - 5 * s, lit(b), SOFT, 1, 0, 1); }
static void bar(float x, float y, float w, float s, const char *n, const char *v, float f, C c) { text(REG, 12 * s, x, y, lit(n), SOFT, 1, 0, 0); text(BOLD, 12.5f * s, x + w, y, lit(v), WHITE, 1, w * .76f, 1); R r = {x, y + 10 * s, w, 5 * s}, z = r; fill(r, 2.5f * s, (C){74, 48, 96}, (C){74, 48, 96}, 0, .85f, 0); if (f > 1) f = 1; if (f > 0) { z.w *= f; if (z.w < 5 * s) z.w = 5 * s; fill(z, 2.5f * s, c, (C){190, 50, 220}, 1, 1, 0); } }
static int shortres(char *b, const void *p, int o) { if (!(AT(uint32_t, p, o) & 1)) return 0; unsigned w = AT(uint32_t, p, o + 4), h = AT(uint32_t, p, o + 8); return w * 9 == h * 16 ? snprintf(b, 24, "%up", h) : snprintf(b, 24, "%ux%u", w, h); }
API void KovaxHud(void *cv, const void *p) {
  if (!cv || !p) return; in(); if (!canvas(cv)) { out(); return; } int full = AT(u8, p, 0x438) & 1; float s = W / (full ? 336.f : 252.f); memset(px, 0, (size_t)W * H * 4); float pad = roundf(10 * s), v, z, shown = 0, real = 0, low = 0; R sh = {pad, pad, W - 2 * pad, H - 2 * pad}; char b[160];
  const u8 *lim = AT(int64_t, p, 0x2e0) >= 0 ? (const u8 *)p + 0x2e0 : 0; float used = 0, bud = 0; int vr = AT(uint64_t, p, 0) <= 1; if (vr) { used = AT(uint64_t, p, 0x240) / 1073741824.f; bud = AT(uint64_t, p, 0x248) / 1073741824.f; if (!(used < 200)) vr = 0; } int bars = full ? optf(p, 0x398, &v) + vr + optf(p, 0x3c0, &v) + optf(p, 0x3d8, &v) : 0;
  if (full) { float lh = 0; if (lim) { T tip = str(lim, 0x18); lh = 32 + (tip.n ? 13 * (1 + (int)(width(REG, 11 * s, tip) / (sh.w - 60 * s) * 1.12f)) : 0); } float want = (84 + 18 + 62 + 16 + 40 + 12 + bars * 29 + 20 + lh + 8) * s; if (sh.h > want) sh.h = want; }
  glow(sh, 8 * s, 9 * s, (C){130, 20, 120}, .45f); fill(sh, 8 * s, (C){38, 10, 58}, (C){18, 5, 32}, 0, .9f, 0); edge(sh, 8 * s, 1.4f * s, (C){190, 40, 200}, .9f); float x = sh.x + 13 * s, w = sh.w - 26 * s, r = x + w, y = sh.y; logo(x - 2 * s, y + 6 * s, 54 * s, 1);
  { int k = shortres(b, p, 0x420); if (!k) b[0] = 0; char o[24]; if (shortres(o, p, 0x42c) && (!k || strcmp(o, b))) k += snprintf(b + k, 40, k ? " > %s" : "%s", o); T u = str(p, 0x298), pr = str(p, 0x2b0); if (u.n && u.n < 20) { k += snprintf(b + k, 40, " \xc2\xb7 %.*s", u.n, u.p); if (pr.n && pr.n < 6) k += snprintf(b + k, 10, " %.*s", pr.n, pr.p); } if (optf(p, 0x378, &v) && v >= 2) snprintf(b + k, 20, " \xc2\xb7 FG %.0fx", v); text(REG, 10.5f * s, r, y + 16 * s, lit(b), SOFT, 1, w - 72 * s, 1); }
  // the big number is what the screen shows. When some of it is made in between, the real one stands beside it by name
  int hr = optf(p, 0x358, &real), hs = optf(p, 0x370, &shown); if (hs || hr) snprintf(b, 40, "%.0f", hs ? shown : real); else strcpy(b, "-"); float a = text(HEAD, 33 * s, x, y + 58 * s, lit(b), WHITE, 1, 0, 0); text(HEAD, 13 * s, x + a + 11 * s, y + 48 * s, lit("FPS"), MAG, 1, 0, 0); if (hs && hr) { snprintf(b, 40, "%.0f real", real); text(REG, 12 * s, x + a + 11 * s, y + 65 * s, lit(b), SOFT, 1, 0, 0); } else if (hr) text(REG, 12 * s, x + a + 11 * s, y + 65 * s, lit("all real"), SOFT, 1, 0, 0);
  if (optf(p, 0x360, &v)) { snprintf(b, 40, "%.1f ms", v); text(BOLD, 16 * s, r, y + 48 * s, lit(b), WHITE, 1, 0, 1); text(REG, 11 * s, r, y + 65 * s, lit("frame time"), SOFT, 1, 0, 1); }
  int hl = optf(p, 0x380, &low) && low > 0, warn = lim && AT(u8, lim, 0x41);
  if (!full) { float gy = sh.y + 88 * s, end = sh.y + sh.h - (warn ? 60 : 42) * s; R g = {x, gy, w, end - gy}; if (g.h > 5 * s) graph(p, g, s); y = end + 14 * s; float c[3] = {x, x + w * .34f, x + w * .74f}; const char *n[3] = {"GPU", "VRAM", "1% low"}; for (int i = 0; i < 3; i++) { text(REG, 10 * s, c[i], y, lit(n[i]), SOFT, 1, 0, 0); strcpy(b, "-"); C k = WHITE; if (i == 0 && optf(p, 0x398, &v)) snprintf(b, 40, "%.0f%%", v); if (i == 1 && vr) { snprintf(b, 40, bud > 0 ? "%.1f/%.1f GB" : "%.1f GB", used, bud); if (bud > 0 && used > bud * .97f) k = BAD; } if (i == 2 && hl) snprintf(b, 40, "%.0f fps", 1000 / low); text(BOLD, 13 * s, c[i], y + 15 * s, lit(b), k, 1, 0, 0); } if (warn) text(BOLD, 11 * s, x, y + 33 * s, str(lim, 0), WARN, 1, w, 0); }
  else {
    y = sh.y + 102 * s; float gh = 62 * s, left = sh.y + sh.h - y, need = (62 + 16 + 40 + 12 + bars * 29 + 20) * s; if (left < need) { gh -= need - left; if (gh < 22 * s) gh = 22 * s; } R g = {x, y, w, gh}; graph(p, g, s); y += gh + 17 * s; const char *n[4] = {"1% low", "0.1% low", "Longest", "Jitter"}; int o[4] = {0x380, 0x388, 0x390, 0x368}; for (int i = 0; i < 4; i++) { float cx = x + w * i / 4; text(REG, 10.5f * s, cx, y, lit(n[i]), SOFT, 1, 0, 0); if (!optf(p, o[i], &v) || v < 0 || (i < 2 && v == 0)) strcpy(b, "-"); else snprintf(b, 40, i < 2 ? "%.0f fps" : "%.1f ms", i < 2 ? 1000 / v : v); text(BOLD, 13.5f * s, cx, y + 17 * s, lit(b), WHITE, 1, 0, 0); } y += 41 * s;
    if (optf(p, 0x398, &v)) { int k = snprintf(b, 60, "%.0f%%", v); if (AT(uint32_t, p, 0x3b8) & 1) k += snprintf(b + k, 20, "   %u \xc2\xb0""C", AT(uint32_t, p, 0x3bc)); if (AT(uint32_t, p, 0x3b0) & 1) k += snprintf(b + k, 20, "   %u W", AT(uint32_t, p, 0x3b4)); if (AT(uint32_t, p, 0x3a8) & 1) snprintf(b + k, 24, "   %u MHz", AT(uint32_t, p, 0x3ac)); bar(x, y, w, s, "GPU", b, v / 100, MAG); y += 29 * s; }
    if (vr) { snprintf(b, 60, bud > 0 ? "%.1f/%.1f GB" : "%.1f GB", used, bud); bar(x, y, w, s, "VRAM", b, bud > 0 ? used / bud : 0, bud > 0 && used > bud * .97f ? BAD : MAG); y += 29 * s; }
    if (optf(p, 0x3c0, &v)) { int k = snprintf(b, 40, "game %.0f%%", v); if (optf(p, 0x3d0, &z)) snprintf(b + k, 40, "   busiest %.0f%%", z); bar(x, y, w, s, "CPU", b, v / 100, MAG); y += 29 * s; }
    if (optf(p, 0x3d8, &v)) { if (optf(p, 0x3e0, &z)) snprintf(b, 60, "%.1f GB, %.1f free", v, z); else snprintf(b, 60, "%.1f GB", v), z = 0; bar(x, y, w, s, "RAM", b, z > 0 ? v / (v + z) : 0, MAG); y += 29 * s; }
    uint64_t go = AT(uint64_t, p, 0x410) + AT(uint64_t, p, 0x418); T re = str(p, 0x2c8); if (y < sh.y + sh.h - 6 * s) { if (go) snprintf(b, 60, "Making pipelines, %llu to go", (unsigned long long)go); else snprintf(b, 60, "%llu pipelines ready", (unsigned long long)AT(uint64_t, p, 0x408)); text(REG, 11.5f * s, x, y, lit(b), go ? WARN : SOFT, 1, w * .7f, 0); if (re.n && re.n < 24) text(REG, 11.5f * s, r, y, re, SOFT, 1, w * .3f, 1); } y += 13 * s;
    if (lim) { R k = {x, y, w, sh.y + sh.h - 9 * s - y}; if (k.h > 16 * s) { C c = AT(u8, lim, 0x40) ? BAD : WARN; fill(k, 4 * s, c, c, 0, .16f, 0); box(k.x, k.y, 3 * s, k.h, c, 1); text(BOLD, 12 * s, x + 11 * s, k.y + 12 * s, str(lim, 0), c, 1, w - 18 * s, 0); if (k.h > 32 * s) wrap(REG, 11 * s, x + 11 * s, k.y + 27 * s, w - 18 * s, 13 * s, (int)((k.h - 20 * s) / (13 * s)), str(lim, 0x18), SOFT); } }
  } out();
}
