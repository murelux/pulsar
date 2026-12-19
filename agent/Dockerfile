FROM golang:1.23-alpine AS build
WORKDIR /src
COPY go.mod main.go disk_unix.go disk_other.go ./
ARG TARGETOS=linux
ARG TARGETARCH=amd64
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -ldflags="-s -w" -o /out/pulsar-agent .

FROM scratch
COPY --from=build /out/pulsar-agent /pulsar-agent
USER 65534:65534
ENTRYPOINT ["/pulsar-agent"]
