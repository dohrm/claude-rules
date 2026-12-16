// Package infra is the witness adapter: it may import the core and a driver.
package infra

import (
	"example.com/gatearch/internal/core"
	"github.com/lib/pq"
)

// Key names where an order is stored.
func Key(o core.Order) string {
	return pq.Driver + "/" + o.ID
}
