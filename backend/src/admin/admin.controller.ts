import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request as ExpressRequest } from 'express';

import { JwtGuard } from '../auth/guards/jwt.guard';

import { RolesGuard } from '../auth/guards/roles.guard';

import { Roles } from '../auth/decorators/roles.decorator';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { Permissions as Perm } from '../auth/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';
import { SuspendUserDto } from './dto/suspend-user.dto';
import { SetUserPermissionsDto } from './dto/set-user-permissions.dto';

interface AuthenticatedUser {
  id: string;
  role: string;
}

@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly prisma: PrismaService,
  ) {}

  @UseGuards(
    JwtGuard,
    RolesGuard,
  )
  @Roles('ADMIN')
  @Get()
  getAdminDashboard() {
    return {
      message: 'Welcome Admin',
    };
  }

  @UseGuards(
    JwtGuard,
    RolesGuard,
  )
  @Roles('ADMIN')
  @Permissions(Perm.USER_SUSPEND)
  @Post('users/:id/suspend')
  async suspendUser(
    @Param('id') id: string,
    @Body() dto: SuspendUserDto,
    @Req() req: ExpressRequest & { user: AuthenticatedUser },
  ) {
    return this.adminService.suspendUser(
      id,
      req.user.id,
      dto.reason,
    );
  }

  @UseGuards(
    JwtGuard,
    RolesGuard,
  )
  @Roles('ADMIN')
  @Permissions(Perm.ANALYTICS_READ)
  @Get('stats')
  async getStats() {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);

    const [
      users,
      properties,
      agents,
      verifiedAgents,
      pendingVerifications,
      pendingProperties,
      propertiesSold,
      subscriptionsActive,
      favorites,
      reviews,
      revenueAgg,
      totalRevenueAgg,
      dailyActiveUserRows,
      monthlyActiveUserRows,
      pendingReports,
      topRegions,
      newUsers30d,
      leadCounts,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.property.count(),
      this.prisma.user.count({ where: { role: 'AGENT' } }),
      this.prisma.user.count({ where: { role: 'AGENT', isVerified: true } }),
      this.prisma.verification.count({ where: { status: 'PENDING' } }),
      this.prisma.property.count({ where: { status: 'PENDING' } }),
      this.prisma.property.count({ where: { status: 'SOLD' } }),
      this.prisma.subscription.count({
        where: {
          active: true,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      }),
      this.prisma.favorite.count(),
      this.prisma.review.count(),
      this.prisma.property.aggregate({
        where: { status: 'SOLD', soldAt: { gte: monthStart } },
        _sum: { soldPrice: true },
      }),
      this.prisma.property.aggregate({
        where: { status: 'SOLD' },
        _sum: { soldPrice: true },
      }),
      this.prisma.auditLog.findMany({
        where: { action: 'LOGIN', createdAt: { gte: todayStart } },
        select: { userId: true },
        distinct: ['userId'],
      }),
      this.prisma.auditLog.findMany({
        where: { action: 'LOGIN', createdAt: { gte: monthStart } },
        select: { userId: true },
        distinct: ['userId'],
      }),
      this.prisma.report.count({ where: { status: 'PENDING' } }),
      this.prisma.property.groupBy({
        by: ['region'],
        _count: { _all: true },
        orderBy: { _count: { region: 'desc' } },
        take: 5,
      }),
      this.prisma.user.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
      this.prisma.lead.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);

    const totalLeads = leadCounts.reduce((sum, r) => sum + r._count._all, 0);
    const closedLeads =
      leadCounts.find((r) => r.status === 'CLOSED')?._count._all ?? 0;
    const leadConversionRate = totalLeads
      ? Math.round((closedLeads / totalLeads) * 1000) / 10
      : 0;

    return {
      users,
      properties,
      agents,
      verifiedAgents,
      propertiesSold,
      // A "success deal" = a listing completed through to SOLD.
      successDeals: propertiesSold,
      pendingVerifications,
      pendingProperties,
      favorites,
      reviews,
      subscriptionsActive,
      monthlyRevenue: revenueAgg._sum.soldPrice ?? 0,
      totalRevenue: totalRevenueAgg._sum.soldPrice ?? 0,
      dailyActiveUsers: dailyActiveUserRows.filter((r) => r.userId).length,
      monthlyActiveUsers: monthlyActiveUserRows.filter((r) => r.userId).length,
      customerAcquisition30d: newUsers30d,
      leadConversionRate,
      // Actionable fraud reports awaiting moderation (was null before the
      // Reports module existed).
      fraudReports: pendingReports,
      topRegions: topRegions.map((r) => ({
        region: r.region,
        count: r._count._all,
      })),
    };
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Permissions(Perm.USER_MANAGE)
  @Patch('users/:id/permissions')
  async setUserPermissions(
    @Param('id') id: string,
    @Body() dto: SetUserPermissionsDto,
    @Req() req: ExpressRequest & { user: AuthenticatedUser },
  ) {
    return this.adminService.setUserPermissions(id, dto.permissions, req.user.id);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('users/:id/permissions')
  async getUserPermissions(
    @Param('id') id: string,
  ) {
    return this.adminService.getUserPermissions(id);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Permissions(Perm.ANALYTICS_READ)
  @Get('analytics')
  async getAnalytics() {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      return {
        start: d,
        end: new Date(d.getFullYear(), d.getMonth() + 1, 1),
        label: d.toLocaleString('en-US', { month: 'short', year: 'numeric' }),
      };
    });

    const [
      monthlyUsers,
      topRegions,
      byStatus,
      totalUsers,
      totalProperties,
      verifiedAgents,
      propertiesSold,
      subscriptionsActive,
      revenueAgg,
      totalRevenueAgg,
      monthlyActiveUserRows,
      newUsers30d,
      pendingReports,
      leadCounts,
    ] =
      await Promise.all([
        Promise.all(
          months.map((m) =>
            this.prisma.user.count({
              where: { createdAt: { gte: m.start, lt: m.end } },
            }),
          ),
        ),
        this.prisma.property.groupBy({
          by: ['region'],
          _count: { _all: true },
          orderBy: { _count: { region: 'desc' } },
          take: 5,
        }),
        this.prisma.property.groupBy({
          by: ['status'],
          _count: { _all: true },
        }),
        this.prisma.user.count(),
        this.prisma.property.count(),
        this.prisma.user.count({ where: { role: 'AGENT', isVerified: true } }),
        this.prisma.property.count({ where: { status: 'SOLD' } }),
        this.prisma.subscription.count({
          where: {
            active: true,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        }),
        // No payment gateway yet: revenue = recorded sale prices of
        // properties marked SOLD this month.
        this.prisma.property.aggregate({
          where: { status: 'SOLD', soldAt: { gte: monthStart } },
          _sum: { soldPrice: true },
        }),
        this.prisma.property.aggregate({
          where: { status: 'SOLD' },
          _sum: { soldPrice: true },
        }),
        this.prisma.auditLog.findMany({
          where: { action: 'LOGIN', createdAt: { gte: monthStart } },
          select: { userId: true },
          distinct: ['userId'],
        }),
        this.prisma.user.count({ where: { createdAt: { gte: thirtyDaysAgo } } }),
        this.prisma.report.count({ where: { status: 'PENDING' } }),
        this.prisma.lead.groupBy({ by: ['status'], _count: { _all: true } }),
      ]);

    const totalLeads = leadCounts.reduce((sum, r) => sum + r._count._all, 0);
    const closedLeads =
      leadCounts.find((r) => r.status === 'CLOSED')?._count._all ?? 0;
    const leadConversionRate = totalLeads
      ? Math.round((closedLeads / totalLeads) * 1000) / 10
      : 0;

    return {
      usersByMonth: months.map((m, i) => ({
        month: m.label,
        count: monthlyUsers[i],
      })),
      propertiesByRegion: topRegions.map((r) => ({
        region: r.region,
        count: r._count._all,
      })),
      propertiesByStatus: byStatus.map((s) => ({
        status: s.status,
        count: s._count._all,
      })),
      totals: {
        users: totalUsers,
        properties: totalProperties,
        agents: await this.prisma.user.count({ where: { role: 'AGENT' } }),
        verifiedAgents,
        propertiesSold,
        successDeals: propertiesSold,
        subscriptionsActive,
        monthlyActiveUsers: monthlyActiveUserRows.filter((r) => r.userId)
          .length,
        customerAcquisition30d: newUsers30d,
        totalRevenue: totalRevenueAgg._sum.soldPrice ?? 0,
        leadConversionRate,
        pendingReports,
      },
      monthlyRevenue: revenueAgg._sum.soldPrice ?? 0,
      totalRevenue: totalRevenueAgg._sum.soldPrice ?? 0,
      monthlyActiveUsers: monthlyActiveUserRows.filter((r) => r.userId).length,
      customerAcquisition30d: newUsers30d,
      leadConversionRate,
      fraudReports: pendingReports,
    };
  }
}
