using System.Net.Http.Json;

namespace Orders.Api;

public sealed class PaymentsClient(HttpClient http)
{
    public Task<Refund?> Refund(string id) => http.GetFromJsonAsync<Refund>($"refunds/{id}");

    public async Task Pay(Order order)
    {
        var url = "/refunds";
        await http.PostAsJsonAsync(url, order);
    }

    public Task<string> Points(string kind, string id) => http.GetStringAsync($"/points-{kind}/{id}");
}
