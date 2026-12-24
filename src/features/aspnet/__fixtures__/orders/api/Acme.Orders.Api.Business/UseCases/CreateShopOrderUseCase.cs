namespace Acme.Orders.Api.Business.UseCases;

public partial class CreateShopOrderUseCase(
    [Field] IOrderRepository orderRepository,
    [Field] IOrderTableValidationService orderTableValidationService,
    [Field] IOrderFactoryService orderFactoryService,
    [Field] IShopMenuTypeService shopMenuTypeService,
    [Field] ILogger<CreateShopOrderUseCase> logger)
    : ICreateShopOrderUseCase
{
    public async Task<OneOf<Success<CreateOrderResponse>, Failure>> ExecuteAsync(EntityGuid shopId, CreateOrderRequest createOrderRequest, CancellationToken cancellationToken)
    {
        if (!Enum.IsDefined(createOrderRequest.Action))
        {
            Log.Warning.CreateOrderInvalidAction(_logger, shopId, createOrderRequest.Action);
            return OrderErrors.InvalidOriginOrder;
        }
        return OrderErrors.OrderLocked;
    }
}
