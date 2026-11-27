export class AppError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'We could not find that page.') {
    super(message, 404);
  }
}

export class ValidationError extends AppError {
  constructor(fields) {
    super('Please fix the highlighted fields.', 422);
    this.fields = fields;
  }
}
