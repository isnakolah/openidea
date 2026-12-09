namespace Ra.CertificationManager.Api.Business.UseCases;

public partial class CreateOrganizationScopeUseCase(
    [Field] IScopeRepository scopeRepository,
    [Field] IScopeSiteValidationService scopeSiteValidationService,
    [Field] IScopeFactoryService scopeFactoryService,
    [Field] IOrganizationCertificationTypeService organizationCertificationTypeService,
    [Field] ILogger<CreateOrganizationScopeUseCase> logger)
    : ICreateOrganizationScopeUseCase
{
    public async Task<OneOf<Success<CreateScopeResponse>, Failure>> ExecuteAsync(RaGuid organizationId, CreateScopeRequest createScopeRequest, CancellationToken cancellationToken)
    {
        if (!Enum.IsDefined(createScopeRequest.Action))
        {
            Log.Warning.CreateScopeInvalidAction(_logger, organizationId, createScopeRequest.Action);
            return ScopeErrors.InvalidOriginScope;
        }
        return ScopeErrors.ScopeLocked;
    }
}
