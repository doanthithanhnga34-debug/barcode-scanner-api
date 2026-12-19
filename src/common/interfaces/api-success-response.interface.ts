export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  timestamp: string;
}
