export class ServiceError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class WorkspaceConflictError extends ServiceError {
  constructor(message = "Another team member changed the workspace. Refresh and try again.") {
    super(message, 409);
  }
}
