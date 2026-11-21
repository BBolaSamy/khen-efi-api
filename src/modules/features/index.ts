// The only file other modules may import. No module depends on features (design section 5):
// its guard and its facet reach the others through platform and identity's registries.
export { FeaturesModule } from './features.module';
export { FeaturesService } from './application/features.service';
