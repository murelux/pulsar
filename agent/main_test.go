package main

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestParsers(t *testing.T) {
	total, idle := parseProcStat("cpu  100 10 40 800 50 0 0 0 0 0\ncpu0 50 5 20 400 25 0 0 0 0 0\n")
	if total != 1000 || idle != 850 {
		t.Fatalf("unexpected cpu stat: total=%d idle=%d", total, idle)
	}

	mt, mu, st, su := parseMemInfo("MemTotal: 4000 kB\nMemAvailable: 1000 kB\nSwapTotal: 2000 kB\nSwapFree: 500 kB\n")
	if mt != 4000*1024 || mu != 3000*1024 || st != 2000*1024 || su != 1500*1024 {
		t.Fatalf("unexpected meminfo: %d %d %d %d", mt, mu, st, su)
	}

	load := parseLoadAvg("0.12 0.34 0.56 1/200 1234\n")
	if load[0] != 0.12 || load[1] != 0.34 || load[2] != 0.56 {
		t.Fatalf("unexpected loadavg: %v", load)
	}

	if got := parseUptime("12345.67 89012.34\n"); got != 12345.67 {
		t.Fatalf("unexpected uptime: %f", got)
	}

	rx, tx := parseNetDev(`Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 9999 10 0 0 0 0 0 0 9999 10 0 0 0 0 0 0
  eth0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0
docker0: 500 5 0 0 0 0 0 0 600 6 0 0 0 0 0 0
veth12: 300 3 0 0 0 0 0 0 400 4 0 0 0 0 0 0
  ens3: 50 1 0 0 0 0 0 0 70 1 0 0 0 0 0 0
`)
	if rx != 1050 || tx != 2070 {
		t.Fatalf("unexpected netdev: rx=%d tx=%d", rx, tx)
	}

	cpuName, cores := parseCPUInfo("processor\t: 0\nmodel name\t: Intel Xeon\nprocessor\t: 1\nmodel name\t: Intel Xeon\n")
	if cpuName != "Intel Xeon" || cores != 2 {
		t.Fatalf("unexpected cpuinfo: %q %d", cpuName, cores)
	}
	if osName := parseOSRelease("NAME=\"Debian\"\nPRETTY_NAME=\"Debian GNU/Linux 12 (bookworm)\"\n"); osName != "Debian GNU/Linux 12 (bookworm)" {
		t.Fatalf("unexpected os release: %q", osName)
	}
}

func TestTCPAndUDPDNSProbes(t *testing.T) {
	// Local TCP listener
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("tcp listen: %v", err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			_ = c.Close()
		}
	}()
	ms, ok := probeTCP(ln.Addr().String(), time.Second)
	if !ok || ms < 0 {
		t.Fatalf("expected tcp probe success, got ok=%v ms=%f", ok, ms)
	}

	// Local mock UDP DNS server
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("udp listen: %v", err)
	}
	defer pc.Close()
	go func() {
		buf := make([]byte, 512)
		n, addr, err := pc.ReadFrom(buf)
		if err != nil || n < 12 {
			return
		}
		resp := make([]byte, 12)
		copy(resp[:2], buf[:2])
		binary.BigEndian.PutUint16(resp[2:4], 0x8180)
		_, _ = pc.WriteTo(resp, addr)
	}()
	ums, uok := probeUDPDNS(pc.LocalAddr().String(), time.Second)
	if !uok || ums < 0 {
		t.Fatalf("expected udp dns probe success, got ok=%v ms=%f", uok, ums)
	}
}

func TestMetricsEndpoint(t *testing.T) {
	c := newCollector(t.TempDir(), t.TempDir(), ProbeConfigFile{})
	mux := newMux(c)
	req := httptest.NewRequest(http.MethodGet, "/metrics.json", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var snap Snapshot
	if err := json.Unmarshal(rec.Body.Bytes(), &snap); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	if snap.Version != version || snap.CPUCores <= 0 {
		t.Fatalf("unexpected snapshot: %+v", snap)
	}
}

func TestPushReport(t *testing.T) {
	var gotAuth string
	var gotSnap Snapshot
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("expected POST, got %s", r.Method)
		}
		gotAuth = r.Header.Get("authorization")
		if err := json.NewDecoder(r.Body).Decode(&gotSnap); err != nil {
			t.Errorf("decode body: %v", err)
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer ts.Close()

	c := newCollector(t.TempDir(), t.TempDir(), ProbeConfigFile{})
	if _, err := sendReport(context.Background(), ts.Client(), ts.URL, "secret-node-token", "", c.snapshot()); err != nil {
		t.Fatalf("sendReport failed: %v", err)
	}
	if gotAuth != "Bearer secret-node-token" {
		t.Fatalf("unexpected auth header: %q", gotAuth)
	}
	if gotSnap.Version != version {
		t.Fatalf("unexpected snapshot version: %q", gotSnap.Version)
	}
}

func TestSecurityGuards(t *testing.T) {
	if err := validatePushURL("https://status.example.com/api/report"); err != nil {
		t.Fatalf("expected valid https push URL: %v", err)
	}
	if err := validatePushURL("http://127.0.0.1:8787/api/report"); err != nil {
		t.Fatalf("expected loopback http allowed for dev: %v", err)
	}
	if err := validatePushURL("http://status.example.com/api/report"); err == nil {
		t.Fatalf("expected remote http push URL to be rejected")
	}
	if err := validateListenAddr("127.0.0.1:9100", false); err != nil {
		t.Fatalf("expected loopback listen allowed: %v", err)
	}
	if err := validateListenAddr("0.0.0.0:9100", false); err == nil {
		t.Fatalf("expected non-loopback listen rejected without override")
	}
	if err := validateListenAddr("0.0.0.0:9100", true); err != nil {
		t.Fatalf("expected non-loopback listen allowed with override: %v", err)
	}
}

func TestProbeTCPAndMedian(t *testing.T) {
	if got := medianFloat64([]float64{30, 10, 20}); got != 20 {
		t.Fatalf("odd median = %v, want 20", got)
	}
	if got := medianFloat64([]float64{40, 10, 20, 30}); got != 25 {
		t.Fatalf("even median = %v, want 25", got)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen failed: %v", err)
	}
	defer ln.Close()
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			_ = conn.Close()
		}
	}()
	addr, err := resolveTargetIP(context.Background(), ln.Addr().String())
	if err != nil || addr != ln.Addr().String() {
		t.Fatalf("resolveTargetIP literal got (%q, %v)", addr, err)
	}
	ms, ok := probeTCP(ln.Addr().String(), 2*time.Second)
	if !ok || ms < 0 {
		t.Fatalf("probeTCP got (%v, %v)", ms, ok)
	}
	c := newCollector(t.TempDir(), t.TempDir(), ProbeConfigFile{})
	if c.getReportInterval() != 15*time.Second {
		t.Fatalf("default reportInterval = %v, want 15s", c.getReportInterval())
	}
	cachedAddr, err := c.resolveCached(context.Background(), ln.Addr().String())
	if err != nil || cachedAddr != ln.Addr().String() {
		t.Fatalf("resolveCached got (%q, %v)", cachedAddr, err)
	}
	c.mu.Lock()
	c.probes = []ProbeSample{{ID: 1, Name: "北京 电信 TCP", Type: "tcp", TS: 1, OK: true}}
	c.probesSeq = 1
	c.providerTraffic = &ProviderTraffic{Used: 1000, Limit: 2000, Multiplier: 1, NextReset: 1799235595, SyncedAt: 1790000000}
	c.providerSeq = 1
	c.mu.Unlock()
	s1, seq1, pseq1 := c.snapshotForPush()
	if len(s1.Probes) != 1 || seq1 != 1 || pseq1 != 1 || s1.ProviderTraffic == nil || s1.ProviderTraffic.Used != 1000 {
		t.Fatalf("first snapshotForPush unexpected: probes=%d seq=%d pseq=%d pt=%+v", len(s1.Probes), seq1, pseq1, s1.ProviderTraffic)
	}
	c.markPushSent(seq1, pseq1)
	s2, _, _ := c.snapshotForPush()
	if len(s2.Probes) != 0 || s2.ProviderTraffic != nil {
		t.Fatalf("second snapshotForPush expected 0 probes and nil provider_traffic after ack, got %d / %+v", len(s2.Probes), s2.ProviderTraffic)
	}
}

func TestFetchKiwiVMServiceInfo(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("expected POST, got %s", r.Method)
		}
		if err := r.ParseForm(); err != nil {
			t.Errorf("parse form: %v", err)
		}
		switch r.Form.Get("veid") {
		case "ok":
			w.Header().Set("content-type", "application/json")
			_, _ = w.Write([]byte(`{"error":0,"data_counter":1000,"plan_monthly_data":5000,"monthly_data_multiplier":2,"data_next_reset":1799235595}`))
		case "apierr":
			_, _ = w.Write([]byte(`{"error":788888,"message":"Authentication failure"}`))
		default:
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte("blocked"))
		}
	}))
	defer srv.Close()

	pt, err := fetchKiwiVMServiceInfo(context.Background(), srv.Client(), srv.URL, "ok", "secret", 1790000123)
	if err != nil {
		t.Fatalf("expected success, got %v", err)
	}
	if pt.Used != 2000 || pt.Limit != 10000 || pt.Multiplier != 2 || pt.NextReset != 1799235595 || pt.SyncedAt != 1790000123 {
		t.Fatalf("unexpected provider traffic: %+v", pt)
	}
	if _, err := fetchKiwiVMServiceInfo(context.Background(), srv.Client(), srv.URL, "apierr", "secret", 1); err == nil {
		t.Fatalf("expected API error")
	}
	if _, err := fetchKiwiVMServiceInfo(context.Background(), srv.Client(), srv.URL, "blocked", "secret", 1); err == nil {
		t.Fatalf("expected HTTP 403 error")
	}
}
