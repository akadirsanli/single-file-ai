;; YZ skills: SIMD matrix multiplication. out[qi*nc+ci] = <Q[qi], C[ci]>
;; Build: node build.mjs --wasm  (needs wabt; the generated base64 is written to src/cekirdek.b64)
(module
 (memory (export "m") 1)
 (func (export "mm") (param $q i32) (param $nq i32) (param $c i32) (param $nc i32) (param $d i32) (param $o i32)
  (local $qi i32) (local $ci i32) (local $cp i32) (local $j i32) (local $d8 i32) (local $db i32)
  (local $a v128) (local $b v128) (local $s f32)
  (local.set $db (i32.shl (local.get $d) (i32.const 2)))
  (local.set $d8 (i32.shl (i32.and (local.get $d) (i32.const -8)) (i32.const 2)))
  (block $qend (loop $ql
   (br_if $qend (i32.ge_u (local.get $qi) (local.get $nq)))
   (local.set $cp (local.get $c))
   (local.set $ci (i32.const 0))
   (block $cend (loop $cl
    (br_if $cend (i32.ge_u (local.get $ci) (local.get $nc)))
    (local.set $a (v128.const i32x4 0 0 0 0))
    (local.set $b (v128.const i32x4 0 0 0 0))
    (local.set $j (i32.const 0))
    (block $je (loop $jl
     (br_if $je (i32.ge_u (local.get $j) (local.get $d8)))
     (local.set $a (f32x4.add (local.get $a) (f32x4.mul
        (v128.load align=4 (i32.add (local.get $q) (local.get $j)))
        (v128.load align=4 (i32.add (local.get $cp) (local.get $j))))))
     (local.set $b (f32x4.add (local.get $b) (f32x4.mul
        (v128.load offset=16 align=4 (i32.add (local.get $q) (local.get $j)))
        (v128.load offset=16 align=4 (i32.add (local.get $cp) (local.get $j))))))
     (local.set $j (i32.add (local.get $j) (i32.const 32)))
     (br $jl)))
    (local.set $a (f32x4.add (local.get $a) (local.get $b)))
    (local.set $s (f32.add
       (f32.add (f32x4.extract_lane 0 (local.get $a)) (f32x4.extract_lane 1 (local.get $a)))
       (f32.add (f32x4.extract_lane 2 (local.get $a)) (f32x4.extract_lane 3 (local.get $a)))))
    (block $te (loop $tl
     (br_if $te (i32.ge_u (local.get $j) (local.get $db)))
     (local.set $s (f32.add (local.get $s) (f32.mul
        (f32.load (i32.add (local.get $q) (local.get $j)))
        (f32.load (i32.add (local.get $cp) (local.get $j))))))
     (local.set $j (i32.add (local.get $j) (i32.const 4)))
     (br $tl)))
    (f32.store (local.get $o) (local.get $s))
    (local.set $o (i32.add (local.get $o) (i32.const 4)))
    (local.set $cp (i32.add (local.get $cp) (local.get $db)))
    (local.set $ci (i32.add (local.get $ci) (i32.const 1)))
    (br $cl)))
   (local.set $q (i32.add (local.get $q) (local.get $db)))
   (local.set $qi (i32.add (local.get $qi) (i32.const 1)))
   (br $ql)))))
