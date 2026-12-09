import type { FilterQuery } from 'mongoose';
import { isValidObjectId } from '../../../infrastructure/database/mongoErrors.js';
import { type Page, type PageRequest, pageOffset } from '../../../shared/http/pagination.js';
import { escapeRegex } from '../../../shared/utils/escapeRegex.js';
import type { VenueFilter, VenueRepository } from '../venue.repository.js';
import type { NewVenue, Venue, VenueSummary } from '../venue.types.js';
import { type VenueDocument, VenueModel } from './venue.model.js';

type VenueSummaryDocument = Omit<VenueDocument, 'sections' | 'layout' | 'createdAt' | 'updatedAt'>;

function toVenue(doc: VenueDocument): Venue {
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    city: doc.city,
    address: doc.address,
    ownerId: doc.ownerId.toHexString(),
    layout: doc.layout,
    sections: doc.sections,
    capacity: doc.capacity,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toSummary(doc: VenueSummaryDocument): VenueSummary {
  return {
    id: doc._id.toHexString(),
    name: doc.name,
    city: doc.city,
    address: doc.address,
    layoutType: doc.layoutType,
    capacity: doc.capacity,
    ownerId: doc.ownerId.toHexString(),
  };
}

export class MongoVenueRepository implements VenueRepository {
  async create(data: NewVenue): Promise<Venue> {
    const doc = await VenueModel.create({ ...data, layoutType: data.layout.type });
    return toVenue(doc.toObject<VenueDocument>());
  }

  async findById(id: string): Promise<Venue | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await VenueModel.findById(id).lean<VenueDocument>().exec();
    return doc ? toVenue(doc) : null;
  }

  async list(filter: VenueFilter, page: PageRequest): Promise<Page<VenueSummary>> {
    const query: FilterQuery<VenueDocument> = {};
    if (filter.q) {
      const pattern = new RegExp(escapeRegex(filter.q), 'i');
      query.$or = [{ name: pattern }, { city: pattern }, { address: pattern }];
    }
    if (filter.city) {
      query.city = new RegExp(`^${escapeRegex(filter.city)}$`, 'i');
    }
    if (filter.ownerId) {
      if (!isValidObjectId(filter.ownerId)) return { items: [], total: 0, ...page };
      query.ownerId = filter.ownerId;
    }

    const [docs, total] = await Promise.all([
      VenueModel.find(query)
        .select('name city address layoutType capacity ownerId')
        .sort({ name: 1, _id: 1 })
        .skip(pageOffset(page))
        .limit(page.limit)
        .lean<VenueSummaryDocument[]>()
        .exec(),
      VenueModel.countDocuments(query).exec(),
    ]);
    return { items: docs.map(toSummary), total, page: page.page, limit: page.limit };
  }

  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const result = await VenueModel.deleteOne({ _id: id }).exec();
    return result.deletedCount === 1;
  }
}
