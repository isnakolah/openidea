namespace Ra.CertificationManager.Web.Endpoints.V1;

internal static class BffScopeEndpoints
{
    public static IEndpointRouteBuilder MapV1ScopeEndpoints(this IEndpointRouteBuilder api, ApiVersionSet apiVersionSet)
    {
        var group = api.MapGroup("/scopes")
            .WithTags("Scopes");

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
                    [FromServices] IGetScopesUseCase useCase,
                    HttpContext context,
                    CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(userContext, page, pageSize, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.Scopes)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<ScopesViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}", async (
            ExternalScopeId scopeId,
            [FromServices] IGetScopeUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(scopeId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.ScopeById)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<ScopeViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}/sites/{siteId}/answers", async (
            ExternalScopeId scopeId,
            SiteId siteId,
            [FromServices] IGetScopeSiteAnswersUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var response = await useCase.ExecuteAsync(scopeId, siteId, userContext, cancellationToken);

            return response.ToResult(context);
        })
        .WithName(EndpointNames.GET.ScopeSiteAnswers)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<GetScopeSiteAnswersViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}/answers", async (
            ExternalScopeId scopeId,
            [FromServices] IGetScopeFarmAnswersUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(scopeId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.ScopeFarmAnswers)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<GetScopeFarmAnswersViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}/certification", async (
            ExternalScopeId scopeId,
            [FromServices] IGetScopeCertificationUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(scopeId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.Certification)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<ScopeCertificationViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}/summary", async (
            ExternalScopeId scopeId,
            [FromServices] IGetScopeSummaryUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(scopeId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.ScopeSummary)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<GetScopeSummaryViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}/review", async (
            ExternalScopeId scopeId,
            [FromServices] IGetScopeReviewUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(scopeId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.ScopeReview)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<GetScopeReviewViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}/caf", async (
            ExternalScopeId scopeId,
            [FromServices] IGetScopeCafUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(scopeId, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.ScopeCaf)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithCommonGetApiResponses<GetScopeCafViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);

        group.MapGet("/{scopeId}/farms", async (
            ExternalScopeId scopeId,
            [FromQuery] int? page,
            [FromQuery] int? pageSize,
            [FromServices] IGetScopeFarmsUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(scopeId, page, pageSize, userContext, cancellationToken);

            return result.ToResult(context);
        })
        .WithName(EndpointNames.GET.ScopeFarms)
        .RequireAuthorization(AuthPolicy.CertificationScope.Read)
        .WithFeatureGate<IsFarmsListEnabled>()
        .WithCommonGetApiResponses<GetScopeFarmsViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);
    }

    private static void MapPostEndpoints(ApiVersionSet apiVersionSet, RouteGroupBuilder group)
    {
        group.MapPost("/", async (
            BffRequest.CreateScopeRequest scopeRequest,
            HttpContext context,
            ICreateScopeUseCase useCase,
            LinkGenerator linker,
            CancellationToken cancellationToken) =>
        {
            var userContext = context.User.GetValidUserContext();

            var result = await useCase.ExecuteAsync(
                scopeRequest,
                userContext,
                cancellationToken);

            return result.ToCreatedResult(context, vm => new Uri(linker.GetUriByName(
                httpContext: context,
                endpointName: EndpointNames.GET.ScopeById,
                values: new { scopeId = vm.Id }) ?? string.Empty));
        })
        .WithName(EndpointNames.POST.Scope)
        .RequireAuthorization(AuthPolicy.CertificationScope.Write)
        .WithCommonPostApiResponses<UpsertScopeViewModel>()
        .WithApiVersionSetAs(apiVersionSet, 1, 0);
    }

#pragma warning disable S101
    private static class EndpointNames
    {
        internal static class GET
        {
            internal const string Certification = "GetScopeCertificationV1";
            internal const string Scopes = "GetScopesV1";
            internal const string ScopeById = "GetScopeByIdV1";
            internal const string ScopeSiteAnswers = "GetScopeSiteAnswersV1";
            internal const string ScopeFarmAnswers = "GetScopeFarmAnswersV1";
            internal const string ScopeSummary = "GetScopeSummaryV1";
            internal const string ScopeReview = "GetScopeReviewV1";
            internal const string ScopeCaf = "GetScopeCafV1";
            internal const string ScopeFarms = "GetScopeFarmsV1";
        }

        internal static class POST
        {
            internal const string Scope = "CreateScopeV1";
            internal const string ConfirmScope = "ConfirmScopeV1";
            internal const string UnlockScope = "UnlockScopeV1";
        }

        internal static class PUT
        {
            internal const string Certification = "UpdateScopeCertificationV1";
            internal const string Scope = "UpdateScopeV1";
            internal const string ScopeSiteAnswers = "UpdateScopeSiteAnswersV1";
            internal const string ScopeFarmAnswers = "UpdateScopeFarmAnswersV1";
            internal const string ScopeCaf = "UpdateScopeCafV1";
        }

        internal static class DELETE
        {
            internal const string Scope = "DeleteScopeV1";
        }
    }
#pragma warning restore S101
}
