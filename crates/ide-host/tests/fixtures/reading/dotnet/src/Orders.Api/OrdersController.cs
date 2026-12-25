using MassTransit;
namespace Orders.Api;
[ApiController]
[Route("api/[controller]")]
public sealed class OrdersController(IPublishEndpoint bus) : ControllerBase
{
    private const string Open = "open";

    [HttpGet(Open)]
    public IActionResult OpenOrders() => Ok();

    [HttpGet("{id}")]
    public IActionResult Get(string id) => Ok(id);

    [HttpPost]
    public async Task<IActionResult> Place(Order order)
    {
        await bus.Publish(new OrderPlaced(order.Id));
        return Accepted();
    }
}

public sealed class PaymentSettledHandler : IConsumer<PaymentSettled>
{
    public Task Consume(ConsumeContext<PaymentSettled> context) => Task.CompletedTask;
}
