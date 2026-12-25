package main

import (
	"fmt"
	"net/http"
	"os"

	"github.com/go-chi/chi/v5"
)

func main() {
	r := chi.NewRouter()
	r.Route("/tables", func(r chi.Router) {
		r.Get("/{id}", show)
		r.Post("/", add)
	})
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", health)
	mux.HandleFunc("/ready", health)
}

func order(id string) (*http.Response, error) {
	base := os.Getenv("ORDERS_URL")
	return http.Get(fmt.Sprintf("%s/orders/%s", base, id))
}

func book(ctx context.Context, body io.Reader) {
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, "http://orders.example.org/bookings", body)
	http.DefaultClient.Do(req)
}
