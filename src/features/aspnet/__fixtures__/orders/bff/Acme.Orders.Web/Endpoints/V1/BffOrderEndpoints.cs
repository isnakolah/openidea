namespace Acme.Orders.Web.Endpoints.V1;

internal static class BffOrderEndpoints
{
    public static IEndpointRouteBuilder MapV1OrderEndpoints(this IEndpointRouteBuilder api, ApiVersionSet apiVersionSet)
    {
        var group = api.MapGroup("/orders")
            .WithTags("Orders");

        MapGetEndpoints(apiVersionSet, group);
        MapPostEndpoints(apiVersionSet, group);
        MapPutEndpoints(apiVersionSet, group);
        MapDeleteEndpoints(apiVersionSet, group);

        return api;
    }

    private static void MapGetEndpoints(ApiVersionSet apiVersionSet, RouteGroupBuilder group)
    {
        group.MapGet("/", async (
                    [FromQuery] int? page,
                    [FromQuery] int? pageSize,
                    [FromServices] IGetOrdersUseCase useCase,
                    HttpContext context,
                    CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(userContext, page, pageSize, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.Orders)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<OrdersViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}", async (
            ExternalOrderId orderId,
            [FromServices] IGetOrderUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(orderId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.OrderById)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<OrderViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}/tables/{tableId}/answers", async (
            ExternalOrderId orderId,
            TableId tableId,
            [FromServices] IGetOrderTableAnswersUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var response = await useCase.ExecuteAsync(orderId, tableId, userContext, cancellationToken);

            return response.ToResult(context);
        })
        .WithName(EndpointNames.GET.OrderTableAnswers)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<GetOrderTableAnswersViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}/answers", async (
            ExternalOrderId orderId,
            [FromServices] IGetOrderDishAnswersUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(orderId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.OrderDishAnswers)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<GetOrderDishAnswersViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}/payment", async (
            ExternalOrderId orderId,
            [FromServices] IGetOrderPaymentUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(orderId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.Payment)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<OrderPaymentViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}/summary", async (
            ExternalOrderId orderId,
            [FromServices] IGetOrderSummaryUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(orderId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.OrderSummary)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<GetOrderSummaryViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}/review", async (
            ExternalOrderId orderId,
            [FromServices] IGetOrderReviewUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(orderId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.OrderReview)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<GetOrderReviewViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}/receipt", async (
            ExternalOrderId orderId,
            [FromServices] IGetOrderReceiptUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(orderId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.OrderReceipt)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithCommonGetApiResponses<GetOrderReceiptViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{orderId}/dishes", async (
            ExternalOrderId orderId,
            [FromQuery] int? page,
            [FromQuery] int? pageSize,
            [FromServices] IGetOrderDishesUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(orderId, page, pageSize, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.OrderDishes)
        .RequireAuthorization(AuthPolicy.Orders.Read)
        .WithFeatureGate<IsDishesListEnabled>()
        .WithCommonGetApiResponses<GetOrderDishesViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);
    }

    private static void MapPostEndpoints(ApiVersionSet apiVersionSet, RouteGroupBuilder group)
    {
        group.MapPost("/", async (
            BffRequest.CreateOrderRequest orderRequest,
            HttpContext context,
            ICreateOrderUseCase useCase,
            LinkGenerator linker,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(
                orderRequest,
                userContext,
                cancellationToken);

            return result.ToCreatedResult(context, vm => new Uri(linker.GetUriByName(
                httpContext: context,
                endpointName: EndpointNames.GET.OrderById,
                values: new { orderId = vm.Id }) ?? string.Empty));
        })
        .WithName(EndpointNames.POST.Order)
        .RequireAuthorization(AuthPolicy.Orders.Write)
        .WithCommonPostApiResponses<UpsertOrderViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);
    }

#pragma warning disable S101
    private static class EndpointNames
    {
        internal static class GET
        {
            internal const string Payment = "GetOrderPaymentV1";
            internal const string Orders = "GetOrdersV1";
            internal const string OrderById = "GetOrderByIdV1";
            internal const string OrderTableAnswers = "GetOrderTableAnswersV1";
            internal const string OrderDishAnswers = "GetOrderDishAnswersV1";
            internal const string OrderSummary = "GetOrderSummaryV1";
            internal const string OrderReview = "GetOrderReviewV1";
            internal const string OrderReceipt = "GetOrderReceiptV1";
            internal const string OrderDishes = "GetOrderDishesV1";
        }

        internal static class POST
        {
            internal const string Order = "CreateOrderV1";
            internal const string ConfirmOrder = "ConfirmOrderV1";
            internal const string UnlockOrder = "UnlockOrderV1";
        }

        internal static class PUT
        {
            internal const string Payment = "UpdateOrderPaymentV1";
            internal const string Order = "UpdateOrderV1";
            internal const string OrderTableAnswers = "UpdateOrderTableAnswersV1";
            internal const string OrderDishAnswers = "UpdateOrderDishAnswersV1";
            internal const string OrderReceipt = "UpdateOrderReceiptV1";
        }

        internal static class DELETE
        {
            internal const string Order = "DeleteOrderV1";
        }
    }
#pragma warning restore S101
}
