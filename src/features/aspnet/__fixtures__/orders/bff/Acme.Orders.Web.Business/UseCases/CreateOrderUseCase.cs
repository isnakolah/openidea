namespace Acme.Orders.Web.Business.UseCases;

public partial class CreateOrderUseCase(
    [Field] IOrdersApiAsUserClient apiClient,
    [Field] ILogger<CreateOrderUseCase> logger)
    : ICreateOrderUseCase
{
    public async Task<OneOf<Success<UpsertOrderViewModel>, Failure>> ExecuteAsync(
        BffRequest.CreateOrderRequest request,
        ValidUserContext userContext,
        CancellationToken cancellationToken)
    {
        // create api request object
        var apiRequest = new ApiRequest.CreateOrderRequest
        {
            SelectedTables = request.SelectedTables,
            Action = request.Action,
            ParentOrderId = request.ParentOrderId,
        };

        var apiResponse = await ApiHelper.CallAsync(
            () => _apiClient.CreateShopOrderV1Async(
                userContext.ShopId.Value,
                apiRequest,
                cancellationToken),
            exWarning => Log.Warning.CreateOrderFailure(_logger, userContext.ShopId, exWarning.Message, exWarning),
            exError => Log.Error.CreateOrderError(_logger, userContext.ShopId, exError.Message, exError),
            ErrorTranslationKeys.UnableToCreateOrder);

        if (!apiResponse.TryPickResult(out var createOrderResponse, out var failure))
        {
            return failure;
        }

        Log.Info.CreatedOrder(_logger, userContext.ShopId, createOrderResponse.Id);
        return new Success<UpsertOrderViewModel>(BuildViewModel(createOrderResponse));
    }

    private static UpsertOrderViewModel BuildViewModel(CreateOrderResponse createOrderResponse)
    {
        return new()
        {
            Id = createOrderResponse.Id
        };
    }
}
