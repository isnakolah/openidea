namespace Ra.CertificationManager.Web.Business.UseCases;

public partial class CreateScopeUseCase(
    [Field] ICertificationManagerApiAsUserClient apiClient,
    [Field] ILogger<CreateScopeUseCase> logger)
    : ICreateScopeUseCase
{
    public async Task<OneOf<Success<UpsertScopeViewModel>, Failure>> ExecuteAsync(
        BffRequest.CreateScopeRequest request,
        ValidUserContext userContext,
        CancellationToken cancellationToken)
    {
        // create api request object
        var apiRequest = new ApiRequest.CreateScopeRequest
        {
            SelectedSites = request.SelectedSites,
            Action = request.Action,
            ParentScopeId = request.ParentScopeId,
        };

        var apiResponse = await ApiHelper.CallAsync(
            () => _apiClient.CreateOrganizationScopeV1Async(
                userContext.OrganizationId.Value,
                apiRequest,
                cancellationToken),
            exWarning => Log.Warning.CreateScopeFailure(_logger, userContext.OrganizationId, exWarning.Message, exWarning),
            exError => Log.Error.CreateScopeError(_logger, userContext.OrganizationId, exError.Message, exError),
            ErrorTranslationKeys.UnableToCreateScope);

        if (!apiResponse.TryPickResult(out var createScopeResponse, out var failure))
        {
            return failure;
        }

        Log.Info.CreatedScope(_logger, userContext.OrganizationId, createScopeResponse.Id);
        return new Success<UpsertScopeViewModel>(BuildViewModel(createScopeResponse));
    }

    private static UpsertScopeViewModel BuildViewModel(CreateScopeResponse createScopeResponse)
    {
        return new()
        {
            Id = createScopeResponse.Id
        };
    }
}
