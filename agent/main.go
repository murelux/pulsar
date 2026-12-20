package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const version = "0.1.1"

const kiwiVMDefaultEndpoint = "https://api.64clouds.com/v1/getServiceInfo"

type ProviderTraffic struct {
	Used       uint64 `json:"used"`
	Limit      uint64 `json:"limit"`
	Multiplier int    `json:"multiplier"`
	NextReset  int64  `json:"next_reset"`
	SyncedAt   int64  `json:"synced_at"`
	Error      string `json:"error,omitempty"`
}

type ReportResponse struct {
	OK            bool             `json:"ok"`
	ProbesVersion string           `json:"probes_version"`
	ProbesConfig  *ProbeConfigFile `json:"probes_config"`
}

type ProbeConfigFile struct {
	ReportIntervalSeconds int           `json:"report_interval_seconds"`
	IntervalSeconds       int           `json:"interval_seconds"`
	TimeoutMS             int           `json:"timeout_ms"`
	Probes                []ProbeTarget `json:"probes"`
}

type ProbeTarget struct {
	ID     int    `json:"id"`
	Name   string `json:"name"`
	Type   string `json:"type"` // "tcp" | "udp-dns"
	Target string `json:"target"`
}

type ProbeSample struct {
	ID      int      `json:"id"`
	Name    string   `json:"name"`
	Type    string   `json:"type"`
	TS      int64    `json:"ts"`
	Latency *float64 `json:"latency"`
	OK      bool     `json:"ok"`
}

type Snapshot struct {
	Version   string        `json:"version"`
	TS        int64         `json:"ts"`
	Hostname  string        `json:"hostname"`
	OS        string        `json:"os"`
	Kernel    string        `json:"kernel"`
	Arch      string        `json:"arch"`
	CPUName   string        `json:"cpu_name"`
	CPUCores  int           `json:"cpu_cores"`
	CPUTotal  uint64        `json:"cpu_total"`
	CPUIdle   uint64        `json:"cpu_idle"`
	Uptime    float64       `json:"uptime"`
	Load      [3]float64    `json:"load"`
	MemTotal  uint64        `json:"mem_total"`
	MemUsed   uint64        `json:"mem_used"`
	SwapTotal uint64        `json:"swap_total"`
	SwapUsed  uint64        `json:"swap_used"`
	DiskTotal uint64        `json:"disk_total"`
	DiskUsed  uint64        `json:"disk_used"`
	NetRX     uint64        `json:"net_rx"`
	NetTX     uint64        `json:"net_tx"`
	TCP             int              `json:"tcp"`
	UDP             int              `json:"udp"`
	Procs           int              `json:"procs"`
	Probes          []ProbeSample    `json:"probes"`
	ProviderTraffic *ProviderTraffic `json:"provider_traffic,omitempty"`
}

type dnsCacheEntry struct {
	addr      string
	expiresAt time.Time
}

type collector struct {
	procDir  string
	rootDir  string
	probeCfg ProbeConfigFile

	mu              sync.RWMutex
	probes          []ProbeSample
	probesSeq       uint64
	sentProbesSeq   uint64
	providerTraffic *ProviderTraffic
	providerSeq     uint64
	sentProviderSeq uint64
	probesVersion   string
	reportInterval  time.Duration
	dnsCache        map[string]dnsCacheEntry

	staticOnce sync.Once
	osName     string
	kernel     string
	cpuName    string
	cpuCores   int
	hostname   string
}

func newCollector(procDir, rootDir string, probeCfg ProbeConfigFile) *collector {
	if probeCfg.IntervalSeconds < 5 {
		probeCfg.IntervalSeconds = 60
	}
	if probeCfg.TimeoutMS < 200 {
		probeCfg.TimeoutMS = 2500
	}
	reportSec := probeCfg.ReportIntervalSeconds
	if reportSec < 1 {
		reportSec = 15
	}
	if reportSec > 300 {
		reportSec = 300
	}
	return &collector{
		procDir:        procDir,
		rootDir:        rootDir,
		probeCfg:       probeCfg,
		reportInterval: time.Duration(reportSec) * time.Second,
		dnsCache:       make(map[string]dnsCacheEntry),
	}
}

func (c *collector) loadStatic() {
	c.staticOnce.Do(func() {
		c.hostname, _ = os.Hostname()
		if raw, err := os.ReadFile(filepath.Join(c.procDir, "version")); err == nil {
			fields := strings.Fields(string(raw))
			if len(fields) >= 3 {
				c.kernel = fields[2]
			}
		}
		if raw, err := os.ReadFile(filepath.Join(c.procDir, "cpuinfo")); err == nil {
			c.cpuName, c.cpuCores = parseCPUInfo(string(raw))
		}
		if c.cpuCores <= 0 {
			c.cpuCores = runtime.NumCPU()
		}
		osRelease := filepath.Join(c.rootDir, "etc", "os-release")
		if raw, err := os.ReadFile(osRelease); err == nil {
			c.osName = parseOSRelease(string(raw))
		}
		if c.osName == "" {
			c.osName = runtime.GOOS
		}
	})
}

func parseOSRelease(content string) string {
	for _, line := range strings.Split(content, "\n") {
		if strings.HasPrefix(line, "PRETTY_NAME=") {
			v := strings.TrimPrefix(line, "PRETTY_NAME=")
			return strings.Trim(strings.TrimSpace(v), `"`)
		}
	}
	return ""
}

func parseCPUInfo(content string) (string, int) {
	var name string
	cores := 0
	for _, line := range strings.Split(content, "\n") {
		if strings.HasPrefix(line, "processor") && strings.Contains(line, ":") {
			cores++
		}
		if name == "" && (strings.HasPrefix(line, "model name") || strings.HasPrefix(line, "Hardware")) {
			if _, after, ok := strings.Cut(line, ":"); ok {
				name = strings.TrimSpace(after)
			}
		}
	}
	return name, cores
}

func parseProcStat(content string) (total, idle uint64) {
	for _, line := range strings.Split(content, "\n") {
		if !strings.HasPrefix(line, "cpu ") {
			continue
		}
		fields := strings.Fields(line)
		for i := 1; i < len(fields); i++ {
			v, err := strconv.ParseUint(fields[i], 10, 64)
			if err != nil {
				continue
			}
			total += v
			// idle (index 4) + iowait (index 5)
			if i == 4 || i == 5 {
				idle += v
			}
		}
		return total, idle
	}
	return 0, 0
}

func parseMemInfo(content string) (memTotal, memUsed, swapTotal, swapUsed uint64) {
	vals := map[string]uint64{}
	for _, line := range strings.Split(content, "\n") {
		k, rest, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) == 0 {
			continue
		}
		kb, err := strconv.ParseUint(fields[0], 10, 64)
		if err != nil {
			continue
		}
		vals[strings.TrimSpace(k)] = kb * 1024
	}
	memTotal = vals["MemTotal"]
	avail, hasAvail := vals["MemAvailable"]
	if !hasAvail {
		avail = vals["MemFree"] + vals["Buffers"] + vals["Cached"]
	}
	if memTotal > avail {
		memUsed = memTotal - avail
	}
	swapTotal = vals["SwapTotal"]
	swapFree := vals["SwapFree"]
	if swapTotal > swapFree {
		swapUsed = swapTotal - swapFree
	}
	return
}

func parseLoadAvg(content string) [3]float64 {
	var load [3]float64
	fields := strings.Fields(content)
	for i := 0; i < 3 && i < len(fields); i++ {
		if v, err := strconv.ParseFloat(fields[i], 64); err == nil {
			load[i] = v
		}
	}
	return load
}

func parseUptime(content string) float64 {
	fields := strings.Fields(content)
	if len(fields) == 0 {
		return 0
	}
	v, err := strconv.ParseFloat(fields[0], 64)
	if err != nil {
		return 0
	}
	return v
}

func parseNetDev(content string) (rx, tx uint64) {
	for _, line := range strings.Split(content, "\n") {
		name, rest, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		iface := strings.TrimSpace(name)
		// Skip loopback and virtual container/bridge duplicate counters.
		if iface == "lo" ||
			strings.HasPrefix(iface, "veth") ||
			strings.HasPrefix(iface, "docker") ||
			strings.HasPrefix(iface, "br-") ||
			strings.HasPrefix(iface, "virbr") {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) < 9 {
			continue
		}
		r, err1 := strconv.ParseUint(fields[0], 10, 64)
		t, err2 := strconv.ParseUint(fields[8], 10, 64)
		if err1 == nil && err2 == nil {
			rx += r
			tx += t
		}
	}
	return rx, tx
}

func countSocketLines(path string) int {
	raw, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	lines := 0
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.TrimSpace(line) != "" {
			lines++
		}
	}
	if lines <= 1 {
		return 0
	}
	return lines - 1 // subtract header
}

func countProcs(procDir string) int {
	entries, err := os.ReadDir(procDir)
	if err != nil {
		return 0
	}
	n := 0
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		name := e.Name()
		if len(name) == 0 || name[0] < '0' || name[0] > '9' {
			continue
		}
		isNum := true
		for i := 1; i < len(name); i++ {
			if name[i] < '0' || name[i] > '9' {
				isNum = false
				break
			}
		}
		if isNum {
			n++
		}
	}
	return n
}

func readDisk(path string) (total, used uint64) {
	return statDisk(path)
}

func (c *collector) snapshot() Snapshot {
	c.loadStatic()
	var s Snapshot
	s.Version = version
	s.TS = time.Now().Unix()
	s.Hostname = c.hostname
	s.OS = c.osName
	s.Kernel = c.kernel
	s.Arch = runtime.GOARCH
	s.CPUName = c.cpuName
	s.CPUCores = c.cpuCores

	if raw, err := os.ReadFile(filepath.Join(c.procDir, "stat")); err == nil {
		s.CPUTotal, s.CPUIdle = parseProcStat(string(raw))
	}
	if raw, err := os.ReadFile(filepath.Join(c.procDir, "meminfo")); err == nil {
		s.MemTotal, s.MemUsed, s.SwapTotal, s.SwapUsed = parseMemInfo(string(raw))
	}
	if raw, err := os.ReadFile(filepath.Join(c.procDir, "loadavg")); err == nil {
		s.Load = parseLoadAvg(string(raw))
	}
	if raw, err := os.ReadFile(filepath.Join(c.procDir, "uptime")); err == nil {
		s.Uptime = parseUptime(string(raw))
	}
	if raw, err := os.ReadFile(filepath.Join(c.procDir, "net", "dev")); err == nil {
		s.NetRX, s.NetTX = parseNetDev(string(raw))
	}
	s.DiskTotal, s.DiskUsed = readDisk(c.rootDir)
	s.TCP = countSocketLines(filepath.Join(c.procDir, "net", "tcp")) + countSocketLines(filepath.Join(c.procDir, "net", "tcp6"))
	s.UDP = countSocketLines(filepath.Join(c.procDir, "net", "udp")) + countSocketLines(filepath.Join(c.procDir, "net", "udp6"))
	s.Procs = countProcs(c.procDir)

	c.mu.RLock()
	if len(c.probes) > 0 {
		s.Probes = make([]ProbeSample, len(c.probes))
		copy(s.Probes, c.probes)
	} else {
		s.Probes = []ProbeSample{}
	}
	c.mu.RUnlock()
	return s
}

const dnsCacheTTL = 5 * time.Minute

// resolveTargetIP resolves hostnames to an IP literal BEFORE timing so DNS lookup
// latency never pollutes TCP RTT. IPv4 is preferred to avoid dual-stack drift jumps.
func resolveTargetIP(ctx context.Context, target string) (string, error) {
	host, port, err := net.SplitHostPort(strings.TrimSpace(target))
	if err != nil {
		return "", err
	}
	if net.ParseIP(host) != nil {
		return net.JoinHostPort(host, port), nil
	}
	addrs, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(addrs) == 0 {
		return "", fmt.Errorf("resolve %s failed", host)
	}
	chosen := addrs[0].IP
	for _, a := range addrs {
		if a.IP.To4() != nil {
			chosen = a.IP
			break
		}
	}
	return net.JoinHostPort(chosen.String(), port), nil
}

func (c *collector) resolveCached(ctx context.Context, target string) (string, error) {
	now := time.Now()
	c.mu.RLock()
	entry, ok := c.dnsCache[target]
	c.mu.RUnlock()
	if ok && now.Before(entry.expiresAt) {
		return entry.addr, nil
	}
	addr, err := resolveTargetIP(ctx, target)
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	if c.dnsCache == nil {
		c.dnsCache = make(map[string]dnsCacheEntry)
	}
	c.dnsCache[target] = dnsCacheEntry{addr: addr, expiresAt: now.Add(dnsCacheTTL)}
	c.mu.Unlock()
	return addr, nil
}

func medianFloat64(xs []float64) float64 {
	if len(xs) == 0 {
		return 0
	}
	cp := make([]float64, len(xs))
	copy(cp, xs)
	for i := 1; i < len(cp); i++ {
		v := cp[i]
		j := i - 1
		for j >= 0 && cp[j] > v {
			cp[j+1] = cp[j]
			j--
		}
		cp[j+1] = v
	}
	m := len(cp) / 2
	if len(cp)%2 == 1 {
		return cp[m]
	}
	return (cp[m-1] + cp[m]) / 2.0
}

func probeTCPOnce(addr string, timeout time.Duration) (float64, bool) {
	dialer := net.Dialer{Timeout: timeout, KeepAlive: -1}
	start := time.Now()
	conn, err := dialer.Dial("tcp", addr)
	elapsed := time.Since(start)
	if err != nil {
		return 0, false
	}
	_ = conn.Close()
	ms := float64(elapsed.Microseconds()) / 1000.0
	return ms, true
}

func probeTCPWithResolver(target string, timeout time.Duration, resolve func(context.Context, string) (string, error)) (float64, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	addr, err := resolve(ctx, target)
	cancel()
	if err != nil {
		return 0, false
	}
	const samples = 3
	var okValues []float64
	for i := 0; i < samples; i++ {
		if ms, ok := probeTCPOnce(addr, timeout); ok {
			okValues = append(okValues, ms)
		}
		if i+1 < samples {
			time.Sleep(50 * time.Millisecond)
		}
	}
	if len(okValues) == 0 {
		return 0, false
	}
	return round2(medianFloat64(okValues)), true
}

func probeTCP(target string, timeout time.Duration) (float64, bool) {
	return probeTCPWithResolver(target, timeout, resolveTargetIP)
}

func buildDNSQuery(domain string) ([]byte, uint16) {
	var idBuf [2]byte
	_, _ = rand.Read(idBuf[:])
	txID := binary.BigEndian.Uint16(idBuf[:])
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.BigEndian, txID)
	// Standard recursive query, QDCOUNT=1
	buf.Write([]byte{0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00})
	for _, label := range strings.Split(strings.TrimSuffix(domain, "."), ".") {
		if len(label) == 0 || len(label) > 63 {
			continue
		}
		buf.WriteByte(byte(len(label)))
		buf.WriteString(label)
	}
	buf.Write([]byte{0x00, 0x00, 0x01, 0x00, 0x01}) // QTYPE=A, QCLASS=IN
	return buf.Bytes(), txID
}

func probeUDPDNS(target string, timeout time.Duration) (float64, bool) {
	query, txID := buildDNSQuery("example.com")
	conn, err := net.DialTimeout("udp", target, timeout)
	if err != nil {
		return 0, false
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(timeout))
	start := time.Now()
	if _, err := conn.Write(query); err != nil {
		return 0, false
	}
	resp := make([]byte, 512)
	n, err := conn.Read(resp)
	if err != nil || n < 12 {
		return 0, false
	}
	if binary.BigEndian.Uint16(resp[:2]) != txID {
		return 0, false
	}
	// QR bit must be 1 (response).
	if resp[2]&0x80 == 0 {
		return 0, false
	}
	ms := float64(time.Since(start).Microseconds()) / 1000.0
	return round2(ms), true
}

func round2(v float64) float64 {
	return float64(int64(v*100+0.5)) / 100.0
}

func (c *collector) runProbesOnce() {
	c.mu.RLock()
	cfg := c.probeCfg
	probes := make([]ProbeTarget, len(cfg.Probes))
	copy(probes, cfg.Probes)
	c.mu.RUnlock()
	if len(probes) == 0 {
		c.mu.Lock()
		c.probes = []ProbeSample{}
		c.mu.Unlock()
		return
	}
	timeout := time.Duration(cfg.TimeoutMS) * time.Millisecond
	results := make([]ProbeSample, len(probes))
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	for i, p := range probes {
		wg.Add(1)
		go func(idx int, target ProbeTarget) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			var ms float64
			var ok bool
			switch strings.ToLower(target.Type) {
			case "udp-dns", "udp":
				ms, ok = probeUDPDNS(target.Target, timeout)
			default:
				ms, ok = probeTCPWithResolver(target.Target, timeout, c.resolveCached)
			}
			sample := ProbeSample{
				ID:   target.ID,
				Name: target.Name,
				Type: target.Type,
				TS:   time.Now().Unix(),
				OK:   ok,
			}
			if ok {
				v := ms
				sample.Latency = &v
			}
			results[idx] = sample
		}(i, p)
	}
	wg.Wait()
	c.mu.Lock()
	c.probes = results
	c.probesSeq++
	c.mu.Unlock()
}

func (c *collector) snapshotForPush() (Snapshot, uint64, uint64) {
	snap := c.snapshot()
	c.mu.RLock()
	pSeq := c.probesSeq
	pSent := c.sentProbesSeq
	provSeq := c.providerSeq
	provSent := c.sentProviderSeq
	var provCopy *ProviderTraffic
	if c.providerTraffic != nil && provSeq != provSent {
		cp := *c.providerTraffic
		provCopy = &cp
	}
	c.mu.RUnlock()
	if pSeq == pSent {
		snap.Probes = []ProbeSample{}
	}
	snap.ProviderTraffic = provCopy
	return snap, pSeq, provSeq
}

func (c *collector) markPushSent(probeSeq, providerSeq uint64) {
	c.mu.Lock()
	if probeSeq > c.sentProbesSeq {
		c.sentProbesSeq = probeSeq
	}
	if providerSeq > c.sentProviderSeq {
		c.sentProviderSeq = providerSeq
	}
	c.mu.Unlock()
}

type kiwiVMResponse struct {
	Error                 int    `json:"error"`
	Message               string `json:"message"`
	DataCounter           uint64 `json:"data_counter"`
	PlanMonthlyData       uint64 `json:"plan_monthly_data"`
	MonthlyDataMultiplier int    `json:"monthly_data_multiplier"`
	DataNextReset         int64  `json:"data_next_reset"`
}

func fetchKiwiVMServiceInfo(ctx context.Context, client *http.Client, endpoint, veid, apiKey string, nowSec int64) (ProviderTraffic, error) {
	form := url.Values{}
	form.Set("veid", strings.TrimSpace(veid))
	form.Set("api_key", strings.TrimSpace(apiKey))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return ProviderTraffic{}, err
	}
	req.Header.Set("content-type", "application/x-www-form-urlencoded")
	req.Header.Set("accept", "application/json")
	req.Header.Set("user-agent", "pulsar-agent/"+version)
	resp, err := client.Do(req)
	if err != nil {
		return ProviderTraffic{}, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return ProviderTraffic{}, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return ProviderTraffic{}, fmt.Errorf("KiwiVM HTTP %d", resp.StatusCode)
	}
	var parsed kiwiVMResponse
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return ProviderTraffic{}, fmt.Errorf("KiwiVM invalid JSON: %w", err)
	}
	if parsed.Error != 0 {
		msg := strings.TrimSpace(parsed.Message)
		if msg == "" {
			msg = fmt.Sprintf("error %d", parsed.Error)
		}
		return ProviderTraffic{}, fmt.Errorf("KiwiVM API: %s", msg)
	}
	mult := parsed.MonthlyDataMultiplier
	if mult <= 0 {
		mult = 1
	}
	return ProviderTraffic{
		Used:       parsed.DataCounter * uint64(mult),
		Limit:      parsed.PlanMonthlyData * uint64(mult),
		Multiplier: mult,
		NextReset:  parsed.DataNextReset,
		SyncedAt:   nowSec,
	}, nil
}

func (c *collector) startKiwiVMSync(stop <-chan struct{}, veid, apiKey string) {
	veid = strings.TrimSpace(veid)
	apiKey = strings.TrimSpace(apiKey)
	if veid == "" || apiKey == "" {
		return
	}
	client := &http.Client{Timeout: 10 * time.Second}
	syncOnce := func() bool {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		nowSec := time.Now().Unix()
		traffic, err := fetchKiwiVMServiceInfo(ctx, client, kiwiVMDefaultEndpoint, veid, apiKey, nowSec)
		c.mu.Lock()
		if err != nil {
			prev := c.providerTraffic
			next := ProviderTraffic{Error: err.Error()}
			if prev != nil {
				next.Used = prev.Used
				next.Limit = prev.Limit
				next.Multiplier = prev.Multiplier
				next.NextReset = prev.NextReset
				next.SyncedAt = prev.SyncedAt
			}
			c.providerTraffic = &next
			c.providerSeq++
			c.mu.Unlock()
			log.Printf("kiwivm sync failed: %v", err)
			return false
		}
		c.providerTraffic = &traffic
		c.providerSeq++
		c.mu.Unlock()
		log.Printf("kiwivm synced: used=%d limit=%d mult=%dx next_reset=%d", traffic.Used, traffic.Limit, traffic.Multiplier, traffic.NextReset)
		return true
	}
	go func() {
		ok := syncOnce()
		for {
			wait := 10 * time.Minute
			if !ok {
				wait = 2 * time.Minute
			}
			timer := time.NewTimer(wait)
			select {
			case <-stop:
				timer.Stop()
				return
			case <-timer.C:
				ok = syncOnce()
			}
		}
	}()
}

func (c *collector) getReportInterval() time.Duration {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if c.reportInterval < time.Second {
		return 15 * time.Second
	}
	return c.reportInterval
}

func (c *collector) getProbesVersion() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.probesVersion
}

func (c *collector) applyRemoteProbeConfig(ver string, raw ProbeConfigFile) {
	clean := normalizeProbeConfig(raw)
	c.mu.Lock()
	c.probeCfg = clean
	c.probesVersion = ver
	if clean.ReportIntervalSeconds >= 1 && clean.ReportIntervalSeconds <= 300 {
		c.reportInterval = time.Duration(clean.ReportIntervalSeconds) * time.Second
	}
	// Reset cached DNS entries when targets change so new endpoints resolve fresh.
	c.dnsCache = make(map[string]dnsCacheEntry)
	c.mu.Unlock()
	log.Printf("updated config from server (version=%s, report=%ds, probe=%ds, targets=%d)", ver, clean.ReportIntervalSeconds, clean.IntervalSeconds, len(clean.Probes))
	go c.runProbesOnce()
}

func (c *collector) startProber(stop <-chan struct{}) {
	go func() {
		c.runProbesOnce()
		for {
			c.mu.RLock()
			intervalSec := c.probeCfg.IntervalSeconds
			c.mu.RUnlock()
			if intervalSec < 5 {
				intervalSec = 30
			}
			timer := time.NewTimer(time.Duration(intervalSec) * time.Second)
			select {
			case <-stop:
				timer.Stop()
				return
			case <-timer.C:
				c.runProbesOnce()
			}
		}
	}()
}

func normalizeProbeConfig(cfg ProbeConfigFile) ProbeConfigFile {
	if cfg.ReportIntervalSeconds < 0 {
		cfg.ReportIntervalSeconds = 15
	}
	if cfg.ReportIntervalSeconds > 300 {
		cfg.ReportIntervalSeconds = 300
	}
	if cfg.IntervalSeconds < 5 {
		cfg.IntervalSeconds = 60
	}
	if cfg.IntervalSeconds > 300 {
		cfg.IntervalSeconds = 300
	}
	if cfg.TimeoutMS < 200 {
		cfg.TimeoutMS = 2500
	}
	if cfg.TimeoutMS > 10000 {
		cfg.TimeoutMS = 10000
	}
	const maxProbes = 48
	valid := make([]ProbeTarget, 0, len(cfg.Probes))
	for _, p := range cfg.Probes {
		if len(valid) >= maxProbes {
			log.Printf("probe config exceeds max %d targets; truncating", maxProbes)
			break
		}
		if p.Type != "tcp" && p.Type != "udp-dns" {
			log.Printf("skipping probe %d (%q): unsupported type %q", p.ID, p.Name, p.Type)
			continue
		}
		if _, _, err := net.SplitHostPort(strings.TrimSpace(p.Target)); err != nil {
			log.Printf("skipping probe %d (%q): invalid host:port %q", p.ID, p.Name, p.Target)
			continue
		}
		valid = append(valid, p)
	}
	cfg.Probes = valid
	return cfg
}

func loadProbeConfig(path string) ProbeConfigFile {
	if path == "" {
		return ProbeConfigFile{}
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return ProbeConfigFile{}
	}
	var cfg ProbeConfigFile
	if err := json.Unmarshal(raw, &cfg); err != nil {
		log.Printf("failed to parse probe config %s: %v", path, err)
		return ProbeConfigFile{}
	}
	return normalizeProbeConfig(cfg)
}

func isLoopbackHost(host string) bool {
	h := strings.Trim(strings.ToLower(strings.TrimSpace(host)), "[]")
	if h == "localhost" {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

func validatePushURL(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return fmt.Errorf("invalid push URL: %q", raw)
	}
	switch strings.ToLower(u.Scheme) {
	case "https":
		return nil
	case "http":
		if isLoopbackHost(u.Hostname()) {
			return nil
		}
		return fmt.Errorf("insecure http:// push URL refused for non-loopback host %q; use https://", u.Hostname())
	default:
		return fmt.Errorf("unsupported push URL scheme %q; use https://", u.Scheme)
	}
}

func validateListenAddr(addr string, allowPublic bool) error {
	host, _, err := net.SplitHostPort(strings.TrimSpace(addr))
	if err != nil {
		return fmt.Errorf("invalid listen address %q: %w", addr, err)
	}
	if !allowPublic && !isLoopbackHost(host) {
		return fmt.Errorf("refusing to bind unauthenticated /metrics.json to non-loopback address %q (pass --allow-public-listen to override)", addr)
	}
	return nil
}

func newMux(c *collector) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("content-type", "text/plain; charset=utf-8")
		_, _ = io.WriteString(w, "ok\n")
	})
	mux.HandleFunc("GET /metrics.json", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("content-type", "application/json; charset=utf-8")
		w.Header().Set("cache-control", "no-store")
		_ = json.NewEncoder(w).Encode(c.snapshot())
	})
	return mux
}

func sendReport(ctx context.Context, client *http.Client, pushURL, token, probesVersion string, snap Snapshot) (*ReportResponse, error) {
	body, err := json.Marshal(snap)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, pushURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("content-type", "application/json")
	req.Header.Set("authorization", "Bearer "+token)
	req.Header.Set("user-agent", "pulsar-agent/"+version)
	if probesVersion != "" {
		req.Header.Set("x-probes-version", probesVersion)
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	respBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 32*1024))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("report HTTP %d", resp.StatusCode)
	}
	if len(respBytes) == 0 {
		return nil, nil
	}
	var parsed ReportResponse
	if err := json.Unmarshal(respBytes, &parsed); err != nil {
		return nil, nil
	}
	return &parsed, nil
}

func runPushLoop(ctx context.Context, c *collector, pushURL, token string, interval time.Duration) {
	if interval < time.Second {
		interval = time.Second
	}
	c.mu.Lock()
	c.reportInterval = interval
	c.mu.Unlock()
	client := &http.Client{Timeout: 8 * time.Second}
	backoff := time.Second
	timer := time.NewTimer(0)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			snap, probeSeq, providerSeq := c.snapshotForPush()
			reqCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
			reply, err := sendReport(reqCtx, client, pushURL, token, c.getProbesVersion(), snap)
			cancel()
			if err != nil {
				log.Printf("push failed: %v (retry in %s)", err, backoff)
				timer.Reset(backoff)
				backoff *= 2
				if backoff > 30*time.Second {
					backoff = 30 * time.Second
				}
			} else {
				c.markPushSent(probeSeq, providerSeq)
				if reply != nil && reply.ProbesConfig != nil && reply.ProbesVersion != "" {
					c.applyRemoteProbeConfig(reply.ProbesVersion, *reply.ProbesConfig)
				}
				backoff = time.Second
				timer.Reset(c.getReportInterval())
			}
		}
	}
}

func readToken(tokenFlag, tokenFileFlag string) string {
	if t := strings.TrimSpace(tokenFlag); t != "" {
		return t
	}
	if p := strings.TrimSpace(tokenFileFlag); p != "" {
		if raw, err := os.ReadFile(p); err == nil {
			return strings.TrimSpace(string(raw))
		}
	}
	return ""
}

func main() {
	listen := flag.String("listen", envOr("PULSAR_LISTEN", "127.0.0.1:9100"), "listen address (pull mode)")
	allowPublicListen := flag.Bool("allow-public-listen", envOr("PULSAR_ALLOW_PUBLIC_LISTEN", "") == "1", "allow binding unauthenticated pull mode to non-loopback address")
	pushURL := flag.String("push-url", envOr("PULSAR_PUSH_URL", ""), "HTTPS report endpoint URL (enables push mode)")
	token := flag.String("token", envOr("PULSAR_TOKEN", ""), "node Bearer token for push mode")
	tokenFile := flag.String("token-file", envOr("PULSAR_TOKEN_FILE", ""), "file containing node Bearer token for push mode")
	intervalSec := flag.Int("interval", envIntOr("PULSAR_INTERVAL", 15), "push interval in seconds (min 1)")
	procDir := flag.String("proc", envOr("PULSAR_PROC", "/proc"), "procfs directory")
	rootDir := flag.String("root", envOr("PULSAR_ROOT", "/"), "root filesystem directory for disk/os-release")
	probesPath := flag.String("probes", envOr("PULSAR_PROBES", "/etc/pulsar-agent/probes.json"), "probe config JSON path")
	kiwivmVEID := flag.String("kiwivm-veid", envOr("PULSAR_KIWIVM_VEID", ""), "optional BandwagonHost KiwiVM VEID for local traffic sync")
	kiwivmAPIKey := flag.String("kiwivm-api-key", envOr("PULSAR_KIWIVM_API_KEY", ""), "optional BandwagonHost KiwiVM API key for local traffic sync")
	showVersion := flag.Bool("version", false, "print version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Println(version)
		return
	}

	probeCfg := loadProbeConfig(*probesPath)
	c := newCollector(*procDir, *rootDir, probeCfg)
	stop := make(chan struct{})
	defer close(stop)
	c.startProber(stop)
	c.startKiwiVMSync(stop, *kiwivmVEID, *kiwivmAPIKey)

	resolvedPushURL := strings.TrimSpace(*pushURL)
	if resolvedPushURL != "" {
		if err := validatePushURL(resolvedPushURL); err != nil {
			log.Fatalf("%v", err)
		}
		resolvedToken := readToken(*token, *tokenFile)
		if resolvedToken == "" {
			log.Fatalf("push mode requires --token / PULSAR_TOKEN or --token-file / PULSAR_TOKEN_FILE")
		}
		if *intervalSec < 1 {
			*intervalSec = 1
		}
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer cancel()
		log.Printf("pulsar-agent %s pushing to %s every %ds (probes=%d)", version, resolvedPushURL, *intervalSec, len(probeCfg.Probes))
		runPushLoop(ctx, c, resolvedPushURL, resolvedToken, time.Duration(*intervalSec)*time.Second)
		return
	}

	if err := validateListenAddr(*listen, *allowPublicListen); err != nil {
		log.Fatalf("%v", err)
	}

	srv := &http.Server{
		Addr:              *listen,
		Handler:           newMux(c),
		ReadHeaderTimeout: 5 * time.Second,
		WriteTimeout:      5 * time.Second,
		IdleTimeout:       30 * time.Second,
	}
	log.Printf("pulsar-agent %s listening on %s (probes=%d)", version, *listen, len(probeCfg.Probes))
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("server error: %v", err)
	}
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envIntOr(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return fallback
}
