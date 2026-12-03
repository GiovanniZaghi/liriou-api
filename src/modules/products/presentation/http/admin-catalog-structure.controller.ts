import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator'
import { JwtAuthGuard } from '../../../auth/presentation/http/jwt-auth.guard'
import {
  DeleteProductGroupUseCase,
  ListProductGroupsUseCase,
  SaveProductGroupUseCase,
} from '../../application/use-cases/groups.use-cases'
import { GetKitCompositionUseCase, SaveKitCompositionUseCase } from '../../application/use-cases/kits.use-cases'
import { KIT_MAX_COMPONENT_QTY, KIT_MAX_COMPONENTS } from '../../domain/kit-composition'
import { GROUP_MAX_PRODUCTS, GROUP_NAME_MAX } from '../../domain/product-group'
import { presentKitComposition, presentProductGroup } from './product.presenter'

export class SaveProductGroupDto {
  @IsString()
  @MaxLength(GROUP_NAME_MAX)
  name: string

  /** Cores do modelo (produtos), na ordem do seletor */
  @IsArray()
  @ArrayMaxSize(GROUP_MAX_PRODUCTS)
  @IsUUID('all', { each: true, message: 'Produto inválido' })
  productIds: string[]
}

export class KitComponentDto {
  /** Manter o id ao editar: as escolhas já feitas nas sacolas continuam valendo */
  @IsOptional()
  @IsUUID()
  id?: string

  @IsInt({ message: 'Quantidade inválida' })
  @Min(1, { message: 'Quantidade mínima é 1' })
  @Max(KIT_MAX_COMPONENT_QTY, { message: `Quantidade máxima é ${KIT_MAX_COMPONENT_QTY}` })
  quantity: number

  /** Peça fixa */
  @IsOptional()
  @IsUUID('all', { message: 'Produto inválido' })
  productId?: string | null

  /** A cliente escolhe a cor deste modelo */
  @IsOptional()
  @IsUUID('all', { message: 'Modelo inválido' })
  groupId?: string | null
}

export class SaveKitCompositionDto {
  @IsArray()
  @ArrayMaxSize(KIT_MAX_COMPONENTS)
  @ValidateNested({ each: true })
  @Type(() => KitComponentDto)
  components: KitComponentDto[]
}

/** Estrutura da vitrine: modelos (cores agrupadas) e itens dos kits. */
@ApiTags('Admin · Modelos e kits')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('admin')
export class AdminCatalogStructureController {
  constructor(
    private readonly listGroups: ListProductGroupsUseCase,
    private readonly saveGroup: SaveProductGroupUseCase,
    private readonly deleteGroup: DeleteProductGroupUseCase,
    private readonly getKit: GetKitCompositionUseCase,
    private readonly saveKit: SaveKitCompositionUseCase,
  ) {}

  @Get('product-groups')
  async groups() {
    return { data: (await this.listGroups.execute()).map(presentProductGroup) }
  }

  @Post('product-groups')
  async createGroup(@Body() { name, productIds }: SaveProductGroupDto) {
    return presentProductGroup(await this.saveGroup.execute({ name, productIds }))
  }

  @Put('product-groups/:id')
  async updateGroup(@Param('id', ParseUUIDPipe) id: string, @Body() { name, productIds }: SaveProductGroupDto) {
    return presentProductGroup(await this.saveGroup.execute({ id, name, productIds }))
  }

  /** As cores voltam a ser produtos soltos na vitrine */
  @Delete('product-groups/:id')
  @HttpCode(204)
  async removeGroup(@Param('id', ParseUUIDPipe) id: string) {
    await this.deleteGroup.execute(id)
  }

  @Get('products/:id/kit')
  async kit(@Param('id', ParseUUIDPipe) id: string) {
    return presentKitComposition(await this.getKit.execute(id))
  }

  @Put('products/:id/kit')
  async updateKit(@Param('id', ParseUUIDPipe) kitId: string, @Body() { components }: SaveKitCompositionDto) {
    const input = components.map((c) => ({ id: c.id, quantity: c.quantity, productId: c.productId ?? null, groupId: c.groupId ?? null }))
    return presentKitComposition(await this.saveKit.execute({ kitId, components: input }))
  }
}
