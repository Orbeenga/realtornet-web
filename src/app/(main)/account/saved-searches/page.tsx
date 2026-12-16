"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, EmptyState, ErrorState, Skeleton } from "@/components";
import { ConfirmDestructiveDialog } from "@/components/ui/ConfirmDestructiveDialog";
import { useGatedAction } from "@/hooks/useGatedAction";
import { emptyGate1Context } from "@/lib/gate-registry";
import {
  useDeleteSavedSearch,
  useExecuteSavedSearch,
  useSavedSearchDetail,
  useSavedSearches,
  useUpdateSavedSearch,
} from "@/features/properties/hooks";
import { buildSavedSearchHref, summarizeSavedSearch } from "@/features/properties/lib/savedSearchParams";
import { notify } from "@/lib/toast";
import {
  SAVED_SEARCH_DELETE_FAILED_TOAST,
  SAVED_SEARCH_DELETED_TOAST,
  SAVED_SEARCH_RUN_FAILED_TOAST,
  SAVED_SEARCH_UPDATE_FAILED_TOAST,
  SAVED_SEARCH_UPDATED_TOAST,
  SEARCH_CRITERIA_JSON_TOAST,
  SEARCH_CRITERIA_OBJECT_TOAST,
} from "@/lib/toast-vocabulary";
import { ApiError } from "@/lib/api/client";
import { formatMembershipDate } from "@/features/agencies/components/membershipHistory";

function SavedSearchListSkeleton() {
  return (
    <div className="space-y-4">
      {Array.from({ length: 3 }).map((_, index) => (
        <Skeleton key={index} className="h-36 w-full rounded-2xl" />
      ))}
    </div>
  );
}

export default function SavedSearchesPage() {
  const router = useRouter();
  const [editingSearchId, setEditingSearchId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editParamsJson, setEditParamsJson] = useState("");
  const savedSearchesQuery = useSavedSearches();
  const savedSearchDetailQuery = useSavedSearchDetail(editingSearchId);
  const executeSavedSearch = useExecuteSavedSearch();
  const updateSavedSearch = useUpdateSavedSearch();
  const deleteSavedSearch = useDeleteSavedSearch();

  const handleRunSearch = async (
    searchId: number,
    searchParams: Record<string, unknown>,
  ) => {
    try {
      await executeSavedSearch.mutateAsync(searchId);
      router.push(buildSavedSearchHref(searchParams));
    } catch (error) {
      if (error instanceof ApiError && typeof error.detail === "string") {
        notify.error(error.detail);
        return;
      }

      notify.error(SAVED_SEARCH_RUN_FAILED_TOAST);
    }
  };

  // Saved-search deletes run through a registry Profile-A gate (item 5
  // migration, was direct-fire): confirm-only dialog, then DELETE.
  const deleteSearchGate = useGatedAction<number>("saved_search_delete", {
    buildContext: () => emptyGate1Context(),
    invoke: (searchId) => deleteSavedSearch.mutateAsync(searchId),
    title: "Delete saved search",
    successToast: SAVED_SEARCH_DELETED_TOAST,
    errorFallback: SAVED_SEARCH_DELETE_FAILED_TOAST,
  });

  const handleDeleteSearch = (searchId: number) => {
    deleteSearchGate.attempt(searchId);
  };

  const handleStartEdit = (searchId: number) => {
    setEditingSearchId(searchId);
    const search = savedSearchesQuery.data?.find(
      (candidate) => candidate.search_id === searchId,
    );

    if (search) {
      setEditName(search.name ?? "");
      setEditParamsJson(JSON.stringify(search.search_params, null, 2));
    }
  };

  const handleCancelEdit = () => {
    setEditingSearchId(null);
    setEditName("");
    setEditParamsJson("");
  };

  const handleUpdateSearch = async (searchId: number) => {
    let parsedParams: Record<string, unknown>;

    try {
      const parsed = JSON.parse(editParamsJson) as unknown;

      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        notify.error(SEARCH_CRITERIA_OBJECT_TOAST);
        return;
      }

      parsedParams = parsed as Record<string, unknown>;
    } catch {
      notify.error(SEARCH_CRITERIA_JSON_TOAST);
      return;
    }

    try {
      await updateSavedSearch.mutateAsync({
        searchId,
        payload: {
          name: editName.trim() || null,
          search_params: parsedParams,
        },
      });
      notify.success(SAVED_SEARCH_UPDATED_TOAST);
      handleCancelEdit();
    } catch (error) {
      if (error instanceof ApiError && typeof error.detail === "string") {
        notify.error(error.detail);
        return;
      }

      notify.error(SAVED_SEARCH_UPDATE_FAILED_TOAST);
    }
  };

  return (
    <div className="mx-auto max-w-[800px] space-y-8">
      <div className="space-y-3">
        <Link
          href="/properties"
          className="inline-flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15.75 19.5L8.25 12l7.5-7.5"
            />
          </svg>
          Back to listings
        </Link>
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
            Saved searches
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Save your favorite filter combinations and reopen them whenever you need.
          </p>
        </div>
      </div>

      {savedSearchesQuery.isLoading ? <SavedSearchListSkeleton /> : null}

      {!savedSearchesQuery.isLoading && savedSearchesQuery.isError ? (
        <ErrorState
          title="Could not load saved searches"
          message="There was a problem loading your saved searches. Please try again."
          onRetry={() => {
            void savedSearchesQuery.refetch();
          }}
        />
      ) : null}

      {!savedSearchesQuery.isLoading &&
      !savedSearchesQuery.isError &&
      (savedSearchesQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="You haven't saved any searches yet"
          description="Use the filter panel on the listings page to save a search."
        />
      ) : null}

      {!savedSearchesQuery.isLoading &&
      !savedSearchesQuery.isError &&
      (savedSearchesQuery.data ?? []).length > 0 ? (
        <div className="space-y-4">
          {(savedSearchesQuery.data ?? []).map((search) => (
            <div
              key={search.search_id}
              className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900"
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-2">
                  {editingSearchId === search.search_id ? (
                    <div className="space-y-3">
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
                        Name
                        <input
                          value={editName}
                          onChange={(event) => setEditName(event.target.value)}
                          className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-ring focus:ring-2 focus:ring-ring/20 focus:outline-none dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                          placeholder="Saved search name"
                        />
                      </label>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-200">
                        Criteria
                        <textarea
                          value={editParamsJson}
                          onChange={(event) => setEditParamsJson(event.target.value)}
                          rows={7}
                          className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-mono text-sm text-gray-900 focus:border-ring focus:ring-2 focus:ring-ring/20 focus:outline-none dark:border-gray-700 dark:bg-gray-950 dark:text-white"
                        />
                      </label>
                    </div>
                  ) : (
                    <>
                      <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                        {search.name?.trim() || summarizeSavedSearch(search.search_params)}
                      </h2>
                      <p className="text-sm text-gray-600 dark:text-gray-300">
                        {summarizeSavedSearch(search.search_params)}
                      </p>
                    </>
                  )}
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Saved {formatMembershipDate(search.created_at)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {editingSearchId === search.search_id ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        loading={
                          updateSavedSearch.isPending &&
                          updateSavedSearch.variables?.searchId === search.search_id
                        }
                        onClick={() => void handleUpdateSearch(search.search_id)}
                      >
                        Save
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleCancelEdit}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        loading={
                          executeSavedSearch.isPending &&
                          executeSavedSearch.variables === search.search_id
                        }
                        onClick={() =>
                          void handleRunSearch(search.search_id, search.search_params)
                        }
                      >
                        Run search
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={
                          savedSearchDetailQuery.isLoading &&
                          editingSearchId === search.search_id
                        }
                        onClick={() => handleStartEdit(search.search_id)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        loading={
                          deleteSavedSearch.isPending &&
                          deleteSavedSearch.variables === search.search_id
                        }
                        onClick={() => handleDeleteSearch(search.search_id)}
                      >
                        Delete
                      </Button>
                      <ConfirmDestructiveDialog
                        {...deleteSearchGate.dialogProps}
                        tokens={
                          deleteSearchGate.seed === null
                            ? {}
                            : {
                                name:
                                  savedSearchesQuery.data?.find(
                                    (s) => s.search_id === deleteSearchGate.seed,
                                  )?.name?.trim() || "this saved search",
                              }
                        }
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
