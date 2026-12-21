import { Branch } from './branch.interface.js';

export const BRANCHES = [
  {
    id: '924281',
    name: 'Lê Đình Cẩn',
    productSheetName: 'Lê Đình Cẩn',
    expirySheetName: 'Lê Đình Cẩn',
    isActive: true,
  },
  {
    id: '925719',
    name: 'Quận 10',
    productSheetName: 'Quận 10',
    expirySheetName: 'Quận 10',
    isActive: true,
  },
  {
    id: '925711',
    name: 'Huỳnh Thiện Lộc',
    productSheetName: 'Huỳnh Thiện Lộc',
    expirySheetName: 'Huỳnh Thiện Lộc',
    isActive: true,
  },
  {
    id: '925713',
    name: 'Đặng Văn Bi',
    productSheetName: 'Đặng Văn Bi',
    expirySheetName: 'Đặng Văn Bi',
    isActive: true,
  },
  {
    id: '925714',
    name: 'Lê Văn Thọ',
    productSheetName: 'Lê Văn Thọ',
    expirySheetName: 'Lê Văn Thọ',
    isActive: true,
  },
  {
    id: '925716',
    name: 'Cần Thơ',
    productSheetName: 'Cần Thơ',
    expirySheetName: 'Cần Thơ',
    isActive: true,
  },
] as const satisfies readonly Branch[];
