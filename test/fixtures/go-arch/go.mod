// Witness module for `just go-arch`. See test/go-gates.test.mjs. github.com/lib/pq
// is a local stand-in, so the forbidden-driver case runs offline.
module example.com/gatearch

go 1.24

require github.com/lib/pq v0.0.0

replace github.com/lib/pq => ./third_party/pq
