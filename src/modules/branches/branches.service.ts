import { HttpStatus, Injectable } from '@nestjs/common';

import { ERROR_CODE } from '../../common/constants/error-code.constant.js';

import { BusinessException } from '../../common/exceptions/business.exception.js';

import { BRANCHES } from './branches.constants.js';
import { Branch } from './branch.interface.js';

@Injectable()
export class BranchesService {
  private readonly branches = new Map<string, Branch>(
    BRANCHES.map((branch) => [branch.id, branch]),
  );

  findAll(): Branch[] {
    return Array.from(this.branches.values()).filter(
      (branch) => branch.isActive,
    );
  }

  findById(branchId: string): Branch {
    const branch = this.branches.get(branchId.trim());

    if (!branch?.isActive) {
      throw new BusinessException(
        ERROR_CODE.BRANCH_NOT_FOUND,
        'Branch not found',
        HttpStatus.NOT_FOUND,
      );
    }

    return branch;
  }
}
