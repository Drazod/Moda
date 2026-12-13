import { Request, Response } from 'express';
import { prisma } from '..';

export const branchCreate = async (req: Request, res: Response) => {
    const { code, name, address, phone, hours, isActive } = req.body;
    if (![code, name, address].every(value => typeof value === 'string' && value.trim())) {
        return res.status(400).json({ message: 'Branch code, name and address are required.' });
    }
    try {
        const branch = await prisma.$transaction(async tx => {
            const row = await tx.branch.create({
                data: { code: code.trim(), name: name.trim(), address: address.trim(), phone, hours, isActive: isActive !== false },
            });
            await tx.log.create({ data: {
                userId: req.user!.id, userName: req.user!.name, action: `Created branch ${row.code} (#${row.id})`,
            } });
            return row;
        });
        res.status(201).json({ message: 'Branch created', branch });
    } catch (error) {
        if ((error as { code?: string }).code === 'P2002') return res.status(409).json({ message: 'Branch code already exists.' });
        res.status(500).json({ message: 'Unable to create branch.' });
    }
}

// Admin: Update branch
export const updateBranch = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { code, name, address, phone, hours, isActive } = req.body;
    const branch = await prisma.$transaction(async tx => {
      const row = await tx.branch.update({
        where: { id: Number(id) }, data: { code, name, address, phone, hours, isActive },
      });
      await tx.log.create({ data: {
        userId: req.user!.id, userName: req.user!.name,
        action: `${isActive === false ? 'Deactivated' : 'Updated'} branch ${row.code} (#${row.id})`,
      } });
      return row;
    });
    res.status(200).json({ message: "Branch updated", branch });
  } catch (error) {
    res.status(500).json({ message: "Error updating branch", error });
  }
};

// Admin: Delete branch
export const deleteBranch = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.branch.delete({ where: { id: parseInt(id) } });
    res.status(200).json({ message: "Branch deleted" });
  } catch (error) {
    res.status(500).json({ message: "Error deleting branch", error });
  }
};

// Admin: Get all branches (no user filter)
export const getAllBranchesForAdmin = async (req: Request, res: Response) => {
  try {
    const branches = await prisma.branch.findMany();
    res.status(200).json({ branches });
  } catch (error) {
    res.status(500).json({ message: "Error fetching branches", error });
  }
};

// Admin: Get all branches ( branchCode and Name only)
export const getAllBranches = async (req: Request, res: Response) => {
  try {
    const branches = await prisma.branch.findMany({
      select: {
        id: true,
        code: true,
        name: true
      }
    });
    res.status(200).json(branches);
  } catch (error) {
    res.status(500).json({ message: "Error fetching branches", error });
  }
};
