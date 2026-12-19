//go:build !unix

package main

func statDisk(_ string) (total, used uint64) {
	return 0, 0
}
