using Microsoft.FeatureManagement;

namespace Ra.CertificationManager.Api.Endpoints.V1;

internal static class RestfulScopeEndpoints
{
    public static IEndpointRouteBuilder MapV1ScopeEndpoints(this IEndpointRouteBuilder api, ApiVersionSet apiVersionSet)
    {
        var organizationScopes = api.MapGroup("/organizations/{organizationId}/scopes");

        MapGetEndpoints(apiVersionSet, organizationScopes);
        MapPutEndpoints(apiVersionSet, organizationScopes);
        MapPatchEndpoints(apiVersionSet, organizationScopes);
        MapPostEndpoints(apiVersionSet, organizationScopes);
        MapDeleteEndpoints(apiVersionSet, organizationScopes);

        return api;
    }

    private static void MapPostEndpoints(ApiVersionSet apiVersionSet, RouteGroupBuilder organizationScopes)
    {
        organizationScopes.MapPost("/", async (
                    CreateScopeRequest createScopeRequest,
                    [FromRoute] RaGuid organizationId,
                    [FromServices] ICreateOrganizationScopeUseCase useCase,
                    HttpContext context,
                    CancellationToken cancellationToken) =>
        {
            var result = await useCase.ExecuteAsync(organizationId, createScopeRequest, cancellationToken);

            return result.ToCreatedResult(context);
        })
        .WithApiVersionSetAs(apiVersionSet, 1, 0)
        .WithCommonPostApiResponses<CreateScopeResponse>()
        .WithDisplayName("Create scope sites for organization")
        .WithName(EndpointNames.POST.CreateOrganizationScope)
        .RequireAuthorization(AuthPolicy.CertificationScope.Write);

        organizationScopes.MapPost("/{scopeId}/confirmation", async (
            [FromRoute] RaGuid organizationId,
            [FromRoute] ExternalScopeId scopeId,
            [FromServices] IConfirmOrganizationScopeUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var result = await useCase.ExecuteAsync(organizationId, scopeId, cancellationToken);

            return result.ToResult(context);
        })
        .WithApiVersionSetAs(apiVersionSet, 1, 0)
        .WithCommonPutApiResponses<ConfirmScopeResponse>(successStatusCode: 200)
        .WithDisplayName("Confirm scope")
        .WithName(EndpointNames.POST.ConfirmScope)
        .RequireAuthorization(AuthPolicy.CertificationScope.Write);

        organizationScopes.MapPost("/{scopeId}/unlock", async (
            [FromRoute] RaGuid organizationId,
            [FromRoute] ExternalScopeId scopeId,
            [FromBody] UnlockScopeRequest request,
            [FromServices] IUnlockOrganizationScopeUseCase useCase,
            HttpContext context,
            CancellationToken cancellationToken) =>
        {
            var result = await useCase.ExecuteAsync(organizationId, scopeId, request, cancellationToken);

            return result.ToNoContentResult(context);
        })
        .WithApiVersionSetAs(apiVersionSet, 1, 0)
        .Produces(StatusCodes.Status204NoContent)
        .WithCommonApiResponses()
        .WithDisplayName("Unlock scope back to confirmed")
        .WithName(EndpointNames.POST.UnlockScope)
        .RequireAuthorization(AuthPolicy.CertificationScope.AdministerAll);
    }

#pragma warning disable S101
    private static class EndpointNames
    {
        internal static class GET
        {
            internal const string OrganizationScopes = "GetOrganizationScopesV1";
            internal const string OrganizationScope = "GetOrganizationScopeV1";
            internal const string OrganizationScopeFarmAnswers = "GetOrganizationScopeFarmAnswersV1";
            internal const string OrganizationScopeSiteAnswers = "GetOrganizationScopeSiteAnswersV1";
            internal const string OrganizationScopeSelectedSites = "GetOrganizationScopeSelectedSitesV1";
            internal const string ScopeCertification = "GetScopeCertificationV1";
            internal const string OrganizationScopeSummary = "GetOrganizationScopeSummaryV1";
            internal const string OrganizationScopeReview = "GetOrganizationScopeReviewV1";
            internal const string OrganizationScopeCaf = "GetOrganizationScopeCafV1";
            internal const string OrganizationScopeFarms = "GetOrganizationScopeFarmsV1";
        }

        internal static class POST
        {
            internal const string CreateOrganizationScope = "CreateOrganizationScopeV1";
            internal const string ConfirmScope = "ConfirmScopeV1";
            internal const string UnlockScope = "UnlockOrganizationScopeV1";
        }

        internal static class PUT
        {
            internal const string UpdateOrganizationScopeSites = "UpdateOrganizationScopeSitesV1";
            internal const string UpdateOrganizationScopeFarmAnswers = "UpdateOrganizationScopeFarmAnswersV1";
            internal const string UpdateOrganizationScopeSiteAnswers = "UpdateOrganizationsScopeSiteAnswersV1";
            internal const string UpdateScopeCertification = "UpdateScopeCertificationV1";
            internal const string UpdateScopeCaf = "UpdateOrganizationScopeCafV1";
        }

        internal static class PATCH
        {
            internal const string PatchOrganizationScope = "PatchScopeV1";
        }

        internal static class DELETE
        {
            internal const string DeleteOrganizationScope = "DeleteOrganizationScopeV1";
        }
    }
#pragma warning restore S101
}
