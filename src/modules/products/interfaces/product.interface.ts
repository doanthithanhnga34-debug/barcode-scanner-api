export interface Product {
  readonly barcode: string;
  readonly name: string;
  readonly image: string | null;
  readonly shelfLifeDays: number | null;
}

export type ProductCatalog = Readonly<Record<string, Product>>;

export type ShelfLifeMap = ReadonlyMap<string, number>;
