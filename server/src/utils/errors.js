// 统一业务错误：携带 HTTP 状态码、业务错误码与可选附加数据（与 API 契约错误码表对齐）
export class ApiError extends Error {
  constructor(status, code, message, data = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}
