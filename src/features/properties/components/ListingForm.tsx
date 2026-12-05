"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@/lib/api/client";
import { PairAmbientText } from "@/features/agencies/components/MembershipHistoryList";
import {
  buildUnknownFieldSummary,
  LISTING_FORM_FIELD_KEYS,
  partitionFieldErrors,
  stripPydanticValuePrefix,
} from "@/features/properties/lib/listingApiErrors";
import { resolveLocationErrorMessage } from "@/features/properties/lib/listingLocationError";
import {
  LocationCascadeSelector,
  type LocationCascadeValue,
} from "@/features/locations/components/LocationCascadeSelector";
import {
  getYearBuiltMax,
  LISTING_STATUSES,
  LISTING_STATUS_LABELS,
  LISTING_TYPES,
  LISTING_TYPE_LABELS,
  YEAR_BUILT_MIN,
} from "@/features/properties/lib/propertyOptions";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  ErrorState,
  Input,
  LoadingState,
} from "@/components";
import { useLocationDetail, usePropertyTypes } from "@/features/properties/hooks";

const optionalNonNegativeInt = z.preprocess(
  (value) => (value === "" || value == null ? null : value),
  z.coerce.number().int().min(0, "Value cannot be negative").nullable(),
);

const YEAR_BUILT_MAX = getYearBuiltMax();
const YEAR_BUILT_RANGE_MESSAGE = `Year built must be between ${YEAR_BUILT_MIN} and ${YEAR_BUILT_MAX}`;

const yearBuiltField = z.preprocess(
  (value) => (value === "" || value == null ? null : value),
  z.coerce
    .number()
    .int()
    .min(YEAR_BUILT_MIN, YEAR_BUILT_RANGE_MESSAGE)
    .max(YEAR_BUILT_MAX, YEAR_BUILT_RANGE_MESSAGE)
    .nullable(),
);

export const listingFormSchema = z
  .object({
    title: z.string().min(1, "Title is required"),
    description: z.string().min(1, "Description is required"),
    price: z.coerce.number().positive("Price must be greater than zero"),
    bedrooms: z.coerce.number().int().min(0, "Bedrooms cannot be negative"),
    bathrooms: z.coerce.number().int("Bathrooms must be a whole number").min(0, "Bathrooms cannot be negative"),
    property_size: z.coerce
      .number()
      .positive("Property size must be greater than zero"),
    listing_type: z.enum(LISTING_TYPES),
    listing_status: z.enum(LISTING_STATUSES),
    property_type_id: z.coerce.number().int().positive("Select a property type"),
    location_id: z.coerce.number().int().min(0).nullable(),
    location_name: z.string().trim().optional(),
    year_built: yearBuiltField,
    parking_spaces: optionalNonNegativeInt,
    has_garden: z.boolean(),
    has_security: z.boolean(),
    has_swimming_pool: z.boolean(),
  })
  .superRefine((values, context) => {
    if ((values.location_id ?? 0) > 0 || values.location_name) {
      return;
    }

    context.addIssue({
      code: "custom",
      path: ["location_name"],
      message: "Search for a location or select one from the catalogue",
    });
  });

type ListingFormInput = z.input<typeof listingFormSchema>;
export type ListingFormValues = z.output<typeof listingFormSchema>;

interface ListingFormProps {
  title: string;
  description?: string;
  submitLabel: string;
  initialValues?: Partial<ListingFormValues>;
  onSubmit: (values: ListingFormValues) => Promise<void>;
  submitting?: boolean;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  children?: ReactNode;
  variant?: "card" | "plain";
}

const defaultValues: ListingFormValues = {
  title: "",
  description: "",
  price: 0,
  bedrooms: 0,
  bathrooms: 0,
  property_size: 0,
  listing_type: "sale",
  listing_status: "available",
  property_type_id: 0,
  location_id: 0,
  location_name: "",
  year_built: null,
  parking_spaces: null,
  has_garden: false,
  has_security: false,
  has_swimming_pool: false,
};

export function ListingForm({
  title,
  description,
  submitLabel,
  initialValues,
  onSubmit,
  submitting = false,
  secondaryActionLabel,
  onSecondaryAction,
  children,
  variant = "card",
}: ListingFormProps) {
  const propertyTypesQuery = usePropertyTypes();
  const initialLocationId = initialValues?.location_id;
  const initialLocationQuery = useLocationDetail(initialLocationId);
  const [locationOverride, setLocationOverride] =
    useState<LocationCascadeValue | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors, isSubmitting, touchedFields, submitCount },
  } = useForm<ListingFormInput, unknown, ListingFormValues>({
    resolver: zodResolver(listingFormSchema),
    defaultValues: {
      ...defaultValues,
      ...initialValues,
    } satisfies ListingFormInput,
  });

  useEffect(() => {
    if (!initialValues) {
      return;
    }

    reset({
      ...defaultValues,
      ...initialValues,
    } satisfies ListingFormInput);
  }, [initialValues, reset]);

  const initialLocationValue = useMemo<LocationCascadeValue>(() => {
    if (initialLocationQuery.data) {
      return {
        state: initialLocationQuery.data.state,
        city: initialLocationQuery.data.city,
        neighborhood: initialLocationQuery.data.neighborhood ?? "",
        locationId: initialLocationQuery.data.location_id,
      };
    }

    return {
      state: "",
      city: "",
      neighborhood: "",
      locationId:
        initialLocationId && initialLocationId > 0 ? initialLocationId : undefined,
      locationName: initialValues?.location_name ?? "",
    };
  }, [initialLocationId, initialLocationQuery.data, initialValues?.location_name]);
  const locationValue = locationOverride ?? initialLocationValue;

  const handleLocationChange = (value: LocationCascadeValue) => {
    setLocationOverride(value);
    setValue("location_id", value.locationId ?? 0, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
    setValue("location_name", value.locationName ?? "", {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
  };

  const locationError = resolveLocationErrorMessage(
    errors.location_id?.message ?? errors.location_name?.message,
    {
      interacted: Boolean(touchedFields.location_id ?? touchedFields.location_name) || submitCount > 0,
      needsNeighborhoodCommit: Boolean(
        locationValue.state && locationValue.city && !locationValue.locationId,
      ),
    },
  );

  const submitHandler = async (values: ListingFormValues) => {
    try {
      await onSubmit(values);
    } catch (error) {
      if (error instanceof ApiError) {
        const { known, unknown } = partitionFieldErrors(
          error.fieldErrors ?? {},
          LISTING_FORM_FIELD_KEYS,
        );

        for (const [field, messages] of known) {
          setError(field as keyof ListingFormValues, {
            message: stripPydanticValuePrefix(messages[0]),
          });
        }

        const unknownSummary = buildUnknownFieldSummary(unknown);

        if (unknownSummary) {
          setError("root", { message: unknownSummary });
        } else if (known.length === 0) {
          setError("root", {
            message:
              typeof error.detail === "string"
                ? error.detail
                : "Could not save listing. Please try again.",
          });
        }

        return;
      }

      setError("root", {
        message: "Could not save listing. Please try again.",
      });
    }
  };

  if (propertyTypesQuery.isLoading || initialLocationQuery.isLoading) {
    return <LoadingState message="Loading listing form..." />;
  }

  if (propertyTypesQuery.isError || initialLocationQuery.isError) {
    return (
      <ErrorState
        title="Could not load listing options"
        message="Property types and locations come from the live backend catalogue. Please try again."
        onRetry={() => {
          void propertyTypesQuery.refetch();
          void initialLocationQuery.refetch();
        }}
      />
    );
  }

  const form = (
    <form className="mx-auto w-full max-w-[800px] space-y-6" onSubmit={handleSubmit(submitHandler)} noValidate>
          <div className="w-full">
            <Input
              label="Title"
              placeholder="Modern 3-bedroom apartment"
              error={errors.title?.message}
              className="h-11 w-full px-3 py-2"
              {...register("title")}
            />
          </div>

          <div className="w-full">
            <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Description
            </label>
            <textarea
              {...register("description")}
              className="h-40 w-full resize-none overflow-y-auto rounded-xl border border-input bg-background px-3 py-2 text-sm shadow-xs transition outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
              placeholder="Describe the property, its location, and standout features."
            />
            {errors.description ? (
              <p className="text-xs text-red-600">{errors.description.message}</p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-6">
            <div className="w-full sm:w-[240px]">
              <Input
                type="number"
                label="Price"
                error={errors.price?.message}
                {...register("price")}
              />
            </div>
            <div className="w-full sm:w-[180px]">
              <Input
                type="number"
                label="Property Size (sqm)"
                error={errors.property_size?.message}
                {...register("property_size")}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <div className="w-full sm:w-[140px]">
              <Input
                type="number"
                label="Bedrooms"
                error={errors.bedrooms?.message}
                {...register("bedrooms")}
              />
            </div>
            <div className="w-full sm:w-[140px]">
              <Input
                type="number"
                label="Bathrooms"
                error={errors.bathrooms?.message}
                {...register("bathrooms")}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <div className="w-full sm:w-[200px]">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Listing Type
              </label>
              <select
                {...register("listing_type")}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-blue-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                {LISTING_TYPES.map((listingType) => (
                  <option key={listingType} value={listingType}>
                    {LISTING_TYPE_LABELS[listingType]}
                  </option>
                ))}
              </select>
              {errors.listing_type ? (
                <p className="text-xs text-red-600">{errors.listing_type.message}</p>
              ) : null}
            </div>

            <div className="w-full sm:w-[200px]">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Listing Status
              </label>
              <select
                {...register("listing_status")}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-blue-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                {LISTING_STATUSES.map((listingStatus) => (
                  <option key={listingStatus} value={listingStatus}>
                    {LISTING_STATUS_LABELS[listingStatus]}
                  </option>
                ))}
              </select>
              {errors.listing_status ? (
                <p className="text-xs text-red-600">{errors.listing_status.message}</p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap gap-6">
            <div className="w-full sm:w-[180px]">
              <Input
                type="number"
                label="Year Built"
                error={errors.year_built?.message}
                {...register("year_built")}
              />
            </div>
            <div className="w-full sm:w-[180px]">
              <Input
                type="number"
                label="Parking Spaces"
                error={errors.parking_spaces?.message}
                {...register("parking_spaces")}
              />
            </div>
          </div>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium text-gray-700 dark:text-gray-300">
              Property Features
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["has_garden", "Garden"],
                ["has_security", "Security"],
                ["has_swimming_pool", "Swimming pool"],
              ].map(([field, label]) => (
                <label
                  key={field}
                  className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    {...register(field as "has_garden" | "has_security" | "has_swimming_pool")}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-6">
            <div className="w-full sm:w-[260px]">
              <label className="text-sm font-medium text-gray-700 dark:text-gray-300">
                Property Type
              </label>
              <select
                {...register("property_type_id")}
                className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-blue-500 focus:outline-none dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              >
                <option value={0}>Select property type</option>
                {(propertyTypesQuery.data ?? []).map((propertyType) => (
                  <option
                    key={propertyType.property_type_id}
                    value={propertyType.property_type_id}
                  >
                    {propertyType.name}
                  </option>
                ))}
              </select>
              {errors.property_type_id ? (
                <p className="text-xs text-red-600">
                  {errors.property_type_id.message}
                </p>
              ) : null}
            </div>

            <div className="w-full sm:w-[260px]">
              <input type="hidden" {...register("location_id")} />
              <input type="hidden" {...register("location_name")} />
              <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                Location
              </p>
              <LocationCascadeSelector
                idPrefix="listing-location"
                value={locationValue}
                onChange={handleLocationChange}
                required
                compact
                allowFreeText
                error={locationError}
              />
            </div>
          </div>

          {children}

          {errors.root ? (
            <PairAmbientText text={errors.root.message} tone="danger" size="sm" />
          ) : null}

          <div className="flex gap-3">
            {secondaryActionLabel && onSecondaryAction ? (
              <Button
                type="button"
                variant="secondary"
                onClick={onSecondaryAction}
              >
                {secondaryActionLabel}
              </Button>
            ) : null}
            <Button type="submit" loading={isSubmitting || submitting}>
              {submitLabel}
            </Button>
          </div>
        </form>
  );

  if (variant === "plain") {
    return form;
  }

  return (
    <Card className="mx-auto w-full max-w-[800px]">
      <CardHeader>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {title}
          </h1>
          {description ? (
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {description}
            </p>
          ) : null}
        </div>
      </CardHeader>
      <CardBody>{form}</CardBody>
    </Card>
  );
}
