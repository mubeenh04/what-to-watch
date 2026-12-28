import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

import { HOME_MIN_AVG, type Section } from '../lib/api';
import { elsewhereFirst, elsewhereFor } from '../lib/elsewhere';
import { colors, fonts } from '../lib/theme';
import type { Action, CardTitle, HomeFilters, TitleSort, TitleType } from '../lib/types';
import type { Found } from '../state/app-data';
import type { Elsewhere } from '../state/use-elsewhere';
import { useTitles } from '../state/use-titles';
import { ElsewhereList, SectionLabel } from './ElsewhereList';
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

const LIST_NAME: Record<CardKind, string> = {
  home: 'Home',
  explore: 'Explore',
  watchlist: 'your Watchlist',
  history: 'History',
};

/** Longest this list's own results wait for the ones from other lists, once they're ready. */
const ELSEWHERE_WAIT_MS = 1500;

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
  /** The same search in every list. */
  elsewhere?: Elsewhere;
  /** The title tapped in an Elsewhere list to get here: goes first, outlined. */
  found?: Found;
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
  elsewhere,
  found,
  sort,
  hasActiveFilters,
  onClearFilters,
}: Props) {
  const { items: loaded, loading, searching, refreshing, loadingMore, error, load, loadMore, move, rate } = useTitles({
    section,
    type,
    filters,
    search,
    sort,
  });

  const items = useMemo(() => {
    const at = found ? loaded.findIndex((i) => i.id === found.id) : -1;
    return at > 0 ? [loaded[at], ...loaded.slice(0, at), ...loaded.slice(at + 1)] : loaded;
  }, [loaded, found]);

  const list = useRef<FlatList<CardTitle>>(null);
  useEffect(() => {
    if (found) list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [found]);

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
  const ownWaiting = typed !== search || searching || (!!search && loading && !items.length);

  // Matches in other lists arrive at about the same time as this list's own. Waiting for both means
  // nothing moves under a finger, but a slow one doesn't hold up results that are ready.
  const elsewhereLoading = !!search && !!elsewhere?.loading;
  const holding = !ownWaiting && elsewhereLoading;
  const [wentAhead, setWentAhead] = useState<string | null>(null);
  useEffect(() => {
    if (!holding) return;
    const t = setTimeout(() => setWentAhead(search ?? null), ELSEWHERE_WAIT_MS);
    return () => clearTimeout(t);
  }, [holding, search]);
  useEffect(() => setWentAhead(null), [search]);
  const late = !!search && wentAhead === search;
  const waiting = ownWaiting || (holding && !late);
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

  const others = search && elsewhere?.matches ? elsewhereFor(elsewhere.matches, section, type) : [];
  const nothingHere = !items.length && !error;
  // Closer matches go above loose ones, unless this list is already on screen or was opened for a title.
  const onTop = others.length > 0 && !found && !late && items.length > 0 && elsewhereFirst(others, items, search!);
  const name = LIST_NAME[kind];
  const typeName = type === 'movie' ? ' movies' : type === 'series' ? ' series' : '';
  // Nothing in this list, but filters are hiding a match that's in it.
  const onlyFiltered = others.length > 0 && others.every((t) => t.filteredOut && t.section === section);
  const elsewhereList = others.length > 0 && (
    <ElsewhereList
      key={search}
      matches={others}
      search={search!}
      label={onlyFiltered ? `In ${name.replace('your ', '')}` : 'Elsewhere'}
    />
  );

  return (
    <>
      <FlatList
        ref={list}
        data={items}
        extraData={rating}
        keyExtractor={(i) => String(i.id)}
        renderItem={({ item }) => (
          <TitleCard
            item={item}
            kind={kind}
            sortedBy={sort?.key}
            found={found?.id === item.id}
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
        ListHeaderComponent={
          onTop ? (
            <View style={styles.onTop}>
              {elsewhereList}
              <SectionLabel>{`In ${name.replace('your ', '')}`}</SectionLabel>
            </View>
          ) : undefined
        }
        ListFooterComponent={
          loadingMore ? (
            <ActivityIndicator style={{ marginVertical: 16 }} color={colors.muted} />
          ) : elsewhereList && !onTop && !nothingHere ? (
            <View style={styles.below}>{elsewhereList}</View>
          ) : undefined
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
          ) : elsewhereList ? (
            <View style={styles.notHere}>
              <View style={styles.notHereWords}>
                <Text style={styles.notHereTitle}>
                  {onlyFiltered
                    ? 'Hidden by your filters'
                    : `Not in ${name}${others.some((t) => t.section === section) ? typeName : ''}`}
                </Text>
                <Text style={styles.notHereText}>
                  {onlyFiltered
                    ? 'Tap a title to clear the filters and see it.'
                    : others.length === 1
                      ? 'But it’s here. Tap to go to it.'
                      : 'But we found these. Tap one to go to it.'}
                </Text>
              </View>
              {elsewhereList}
            </View>
          ) : elsewhereLoading ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{`NOT IN ${name.replace('your ', '').toUpperCase()}`}</Text>
              <Text style={styles.emptyText}>Checking your other lists…</Text>
              <ActivityIndicator style={{ marginTop: 14 }} color={colors.red} />
            </View>
          ) : search && elsewhere?.matches ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>NO MATCHES ANYWHERE</Text>
              <Text style={styles.emptyText}>
                {`Nothing in Home, Explore, your Watchlist or History matches “${search}”. Titles you hid or removed, and Home titles rated below ${HOME_MIN_AVG}, aren’t searched.`}
              </Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>ALL CLEAR</Text>
              <Text style={styles.emptyText}>
                {search
                  ? `Nothing matches “${search}”${hasActiveFilters ? ' with these filters' : ''}.${elsewhere?.failed ? ' Your other lists couldn’t be checked.' : ''}`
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
  onTop: { gap: 14, marginBottom: 10 },
  below: { marginTop: 14 },
  notHere: { gap: 14 },
  notHereWords: { paddingHorizontal: 4, paddingTop: 6, gap: 3 },
  notHereTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 19, lineHeight: 23 },
  notHereText: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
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
