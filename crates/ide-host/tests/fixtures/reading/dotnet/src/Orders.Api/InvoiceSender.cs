using Azure.Messaging.ServiceBus;

namespace Orders.Api;

public sealed class InvoiceSender(ServiceBusClient client, IConfiguration config)
{
    private readonly ServiceBusSender _invoices = client.CreateSender(config["Queues:Invoices"]);
    private readonly ServiceBusProcessor _kitchen = client.CreateProcessor("kitchen-done");

    public ServiceBusSender For(string shop) => client.CreateSender($"shop-{shop}");
}
