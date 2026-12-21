import { Controller, Get, Param } from '@nestjs/common';

import { BranchesService } from './branches.service.js';

interface BranchResponse {
  id: string;
  name: string;
}

@Controller('branches')
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Get()
  findAll(): BranchResponse[] {
    return this.branchesService.findAll().map((branch) => ({
      id: branch.id,
      name: branch.name,
    }));
  }

  @Get(':branchId')
  findById(@Param('branchId') branchId: string): BranchResponse {
    const branch = this.branchesService.findById(branchId);

    return {
      id: branch.id,
      name: branch.name,
    };
  }
}
