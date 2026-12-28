import * as Haptics from 'expo-haptics';
import { useCallback, useLayoutEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  LayoutAnimation,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import type { Section } from '../lib/api';
import { colors, fonts } from '../lib/theme';
import type { Action, CardTitle, HomeFilters, TitleSort, TitleType } from '../lib/types';
import { useTitles } from '../state/use-titles';
import { RateDialog } from './RateDialog';
import { SearchPlaceholder } from './SearchPlaceholder';
import { TitleCard, type CardKind } from './TitleCard';
import { WhereDialog } from './WhereDialog';

export const EMPTY_TEXT: Record<CardKind, string> = {
  home: 'Nothing here yet. Titles on Netflix or your drives show up here.',
  explore: "You've gone through every recommendation. New picks will show up here.",
  watchlist: 'Nothing to get right now. Add titles from Explore.',
  history: 'Nothing watched yet. Tap Watched on any title and it lands here.',
};

type Props = {
  section: Section;
  type: TitleType | null;
  kind: CardKind;
  filters?: HomeFilters;
  search?: string;
  /** What's in the search bar now. Differs from `search` until typing pauses. */
  typed?: string;
  /** Told when this list starts and stops waiting for search results. */
  onSearching?: (searching: boolean) => void;
  sort?: TitleSort;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
};

export function TitleList({
  section,
  type,
  kind,
  filters,
  search,
  typed = search,
  onSearching,
  sort,
  hasActiveFilters,
  onClearFilters,
}: Props) {
  const { items, loading, searching, refreshing, loadingMore, error, load, loadMore, move, rate } = useTitles({
    section,
    type,
    filters,
    search,
    sort,
  });

  // The title Watched was tapped on: its card is up in the rating dialog until it's rated or skipped.
  const [rating, setRating] = useState<{ item: CardTitle; top?: number } | null>(null);

  // Explore: the title whose streaming services are being shown.
  const [where, setWhere] = useState<CardTitle | null>(null);

  const onAction = useCallback(
    (item: CardTitle, action: Action, top?: number) => {
      Haptics.selectionAsync().catch(() => {});
      if (action === 'watched') {
        setRating({ item, top });
        return;
      }
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      move(item, action);
    },
    [move],
  );

  const onRate = useCallback(
    (item: CardTitle, rating: number | null) => {
      Haptics.selectionAsync().catch(() => {});
      rate(item, rating);
    },
    [rate],
  );

  const onRated = useCallback(
    (item: CardTitle, value?: number | null) => {
      setRating(null);
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      move(item, 'watched', value);
    },
    [move],
  );

  const dialog = rating && (
    <RateDialog key={rating.item.id} item={rating.item} kind={kind} fromTop={rating.top} onDone={onRated} />
  );

  // Also covers trying again after a failed search.
  const waiting = typed !== search || searching || (!!search && loading && !items.length);
  useLayoutEffect(() => onSearching?.(waiting), [onSearching, waiting]);

  if (waiting) {
    return (
      <>
        <SearchPlaceholder query={typed ?? ''} />
        {dialog}
      </>
    );
  }

  if (loading && !items.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.red} />
        {dialog}
      </View>
    );
  }

  return (
    <>
      <FlatList
        data={items}
        extraData={rating}
        keyExtractor={(i) => String(i.id)}
        renderItem={({ item }) => (
          <TitleCard
            item={item}
            kind={kind}
            sortedBy={sort?.key}
            lifted={rating?.item.id === item.id}
            onAction={onAction}
            onRate={kind === 'history' ? onRate : undefined}
            onWhere={kind === 'explore' ? setWhere : undefined}
          />
        )}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={Separator}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        initialNumToRender={6}
        windowSize={7}
        removeClippedSubviews
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load('refresh')}
            tintColor={colors.red}
            colors={[colors.red]}
            progressBackgroundColor={colors.surface}
          />
        }
        ListFooterComponent={
          loadingMore ? <ActivityIndicator style={{ marginVertical: 16 }} color={colors.muted} /> : undefined
        }
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>SOMETHING WENT WRONG</Text>
              <Text style={styles.emptyText}>{error}</Text>
              <Pressable style={styles.emptyBtn} onPress={() => load('initial')}>
                <Text style={styles.emptyBtnText}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>ALL CLEAR</Text>
              <Text style={styles.emptyText}>
                {search
                  ? `Nothing matches “${search}”${hasActiveFilters ? ' with these filters' : ''}.`
                  : hasActiveFilters
                    ? 'Nothing matches these filters. Try a wider year range or lower minimum scores.'
                    : EMPTY_TEXT[kind]}
              </Text>
              {hasActiveFilters && onClearFilters && (
                <Pressable style={styles.emptyBtn} onPress={onClearFilters}>
                  <Text style={styles.emptyBtnText}>Clear filters</Text>
                </Pressable>
              )}
            </View>
          )
        }
      />
      {dialog}
      {where && <WhereDialog key={where.id} item={where} onClose={() => setWhere(null)} />}
    </>
  );
}

const Separator = () => <View style={{ height: 14 }} />;

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 96, flexGrow: 1 },
  empty: { marginTop: 40, marginHorizontal: 10, alignItems: 'center' },
  emptyTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 21, letterSpacing: 0.8, marginBottom: 6 },
  emptyText: { color: colors.muted, fontFamily: fonts.body, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  emptyBtn: {
    marginTop: 14,
    backgroundColor: colors.red,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  emptyBtnText: { color: '#fff', fontFamily: fonts.bodyBold, fontSize: 14 },
});
