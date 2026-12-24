using Microsoft.FeatureManagement;

namespace Acme.Orders.Api.Endpoints.V1;

internal static class RestfulOrderEndpoints
{
    public static IEndpointRouteBuilder MapV1OrderEndpoints(this IEndpointRouteBuilder api, ApiVersionSet apiVersionSet)
    {
        var shopOrders = api.MapGroup("/shops/{shopId}/orders");

        MapGetEndpoints(apiVersionSet, shopOrders);
        MapPutEndpoints(apiVersionSet, shopOrders);
        MapPatchEndpoints(apiVersionSet, shopOrders);
        MapPostEndpoints(apiVersionSet, shopOrders);
        MapDeleteEndpoints(apiVersionSet, shopOrders);

        return api;
    }

    private static void MapPostEndpoints(ApiVersionSet apiVersionSet, RouteGroupBuilder shopOrders)
    {
        shopOrders.MapPost("/", async (
                    CreateOrderRequest createOrderRequest,
                    [FromRoute] EntityGuid shopId,
                    [FromServices] ICreateShopOrderUseCase useCase,
                    HttpContext context,
                    CancellationToken cancellationToken) =>
        {
            var result = await useCase.ExecuteAsync(shopId, createOrderRequest, cancellationToken);

            return result.ToCreatedResult(context);
        })
        .WithApiVersionSetAs(apiVersionSet, 1, 0)
        .WithCommonPostApiResponses<CreateOrderResponse>()
        .WithDisplayName("Create order tables for shop")
        .WithName(EndpointNames.POST.CreateShopOrder)
        .RequireAuthorization(AuthPolicy.Orders.Write);

        shopOrders.MapPost("/{orderId}/confirmation", async (
            [FromRoute] EntityGuid shopId,
            [FromRoute] ExternalOrderId orderId,
            [FromServices] IConfirmShopOrderUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var result = await useCase.ExecuteAsync(shopId, orderId, cancellationToken);

            return result.ToResult(context);
        })
        .WithApiVersionSetAs(apiVersionSet, 1, 0)
        .WithCommonPutApiResponses<ConfirmOrderResponse>(successStatusCode: 200)
        .WithDisplayName("Confirm order")
        .WithName(EndpointNames.POST.ConfirmOrder)
        .RequireAuthorization(AuthPolicy.Orders.Write);

        shopOrders.MapPost("/{orderId}/unlock", async (
            [FromRoute] EntityGuid shopId,
            [FromRoute] ExternalOrderId orderId,
            [FromBody] UnlockOrderRequest request,
            [FromServices] IUnlockShopOrderUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var result = await useCase.ExecuteAsync(shopId, orderId, request, cancellationToken);

            return result.ToNoContentResult(context);
        })
        .WithApiVersionSetAs(apiVersionSet, 1, 0)
        .Produces(StatusCodes.Status204NoContent)
        .WithCommonApiResponses()
        .WithDisplayName("Unlock order back to confirmed")
        .WithName(EndpointNames.POST.UnlockOrder)
        .RequireAuthorization(AuthPolicy.Orders.AdministerAll);
    }

#pragma warning disable S101
    private static class EndpointNames
    {
        internal static class GET
        {
            internal const string ShopOrders = "GetShopOrdersV1";
            internal const string ShopOrder = "GetShopOrderV1";
            internal const string ShopOrderDishAnswers = "GetShopOrderDishAnswersV1";
            internal const string ShopOrderTableAnswers = "GetShopOrderTableAnswersV1";
            internal const string ShopOrderSelectedTables = "GetShopOrderSelectedTablesV1";
            internal const string OrderPayment = "GetOrderPaymentV1";
            internal const string ShopOrderSummary = "GetShopOrderSummaryV1";
            internal const string ShopOrderReview = "GetShopOrderReviewV1";
            internal const string ShopOrderReceipt = "GetShopOrderReceiptV1";
            internal const string ShopOrderDishes = "GetShopOrderDishesV1";
        }

        internal static class POST
        {
            internal const string CreateShopOrder = "CreateShopOrderV1";
            internal const string ConfirmOrder = "ConfirmOrderV1";
            internal const string UnlockOrder = "UnlockShopOrderV1";
        }

        internal static class PUT
        {
            internal const string UpdateShopOrderTables = "UpdateShopOrderTablesV1";
            internal const string UpdateShopOrderDishAnswers = "UpdateShopOrderDishAnswersV1";
            internal const string UpdateShopOrderTableAnswers = "UpdateShopsOrderTableAnswersV1";
            internal const string UpdateOrderPayment = "UpdateOrderPaymentV1";
            internal const string UpdateOrderReceipt = "UpdateShopOrderReceiptV1";
        }

        internal static class PATCH
        {
            internal const string PatchShopOrder = "PatchOrderV1";
        }

        internal static class DELETE
        {
            internal const string DeleteShopOrder = "DeleteShopOrderV1";
        }
    }
#pragma warning restore S101
}
