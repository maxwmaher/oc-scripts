import config from '../../integration-users.config';
import * as helpers from '../../helpers';
import { readFileSync } from 'fs';
import { join } from 'path';

// Use this script to seed an OrderCloud organization with categories and products based on Reflketions product feed file.

async function seedOCOrgWithProductData() {
  // SETUP

  // Helper to sanitize IDs
  function sanitizeID(id: string): string {
    return id.replace(/[()\/\\ .]/g, '_');
  }

  const offsetJSONPath = join(
    __dirname,
    '../../inputData/digikeyData/battery/offset250.json'
  );

  const raw = readFileSync(offsetJSONPath, 'utf-8');
  const offsetjsonData = JSON.parse(raw);

  const productFeed = offsetjsonData.Products;

  await postProducts(productFeed, 'catalog', 'https:');

  async function postProducts(
    productFeed: any[],
    catalogID: string,
    imageUrlPrefix = ''
  ) {
    const creds = config.test.Digikey.Admin;
    const sdk = await helpers.ocClient(
      creds.clientID,
      creds.clientSecret,
      'Sandbox'
    );
    let productProgress = 1;
    let productErrors = {};
    const total = productFeed.length;

    console.log(`Posting ${productFeed.length} of parent products.`);

    for (const row of productFeed) {
      const sanitizedParentProductID = sanitizeID(
        row.ManufacturerProductNumber
      );

      // Post price schedule - cancel this, pricing will only be loaded onto child product level
      // const priceScheduleRequest = {
      //   ID: sanitizedID,
      //   Name: row.Description.ProductDescription,
      //   PriceBreaks: row.ProductVariations?.[0]?.StandardPricing?.map(
      //     price => ({
      //       Quantity: price.BreakQuantity,
      //       Price: price.UnitPrice,
      //     })
      //   ),
      // };

      // console.log('Price Schedule Request', priceScheduleRequest);

      // try {
      //   console.log(
      //     `Posting price schedule ${
      //       row.priceScheduleRequest
      //     } at ${new Date().toISOString()}`
      //   );
      //   await sdk.PriceSchedules.Create(priceScheduleRequest);
      //   console.log(
      //     `Finished price schedule ${
      //       row.ManufacturerProductNumber
      //     } at ${new Date().toISOString()}`
      //   );
      // } catch (ex) {
      //   console.log('Price Schedule Error', ex);
      // }

      // Post parent product
      const parameterKeyMap: Record<string, string> = {
        'Driver Circuitry': 'DriverCircuitry',
        'Input Type': 'InputType',
        'Voltage - Rated': 'VoltageRated',
        'Voltage Range': 'VoltageRange',
        Frequency: 'Frequency',
        Technology: 'Technology',
        'Operating Mode': 'OperatingMode',
        Duration: 'Duration',
        'Sound Pressure Level (SPL)': 'SoundPressureLevelSPL',
        'Current - Supply': 'CurrentSupply',
        'Port Location': 'PortLocation',
        'Operating Temperature': 'OperatingTemperature',
        'Approval Agency': 'ApprovalAgency',
        Ratings: 'Ratings',
        'Mounting Type': 'MountingType',
        Termination: 'Termination',
        'Size / Dimension': 'SizeDimension',
        'Height - Seated (Max)': 'HeightSeatedMax',
        'Acccesory Type': 'AccessoryType',
        'For Use With/Related Products': 'ForUseWithRelatedProducts',
        'Battery Type, Function': 'BatteryTypeFunction',
        Style: 'Style',
        'Battery Cell Size': 'BatteryCellSize',
        'Number of Cells': 'NumberOfCells',
        'Battery Series': 'BatterySeries',
        'Termination Style': 'TerminationStyle',
        'Height Above Board': 'HeightAboveBoard',
        'Battery Chemistry': 'BatteryChemistry',
        Capacity: 'Capacity',
        Features: 'Features',
      };

      const facets: Record<string, string | string[]> = {};

      row.Parameters?.forEach(param => {
        const key = parameterKeyMap[param.ParameterText];
        if (key && param.ValueText) {
          facets[key] = param.ValueText;
        }
      });

      if (row.Category?.Name) facets.CategoryName = row.Category.Name;
      if (row.Manufacturer?.Name)
        facets.ManufacturerName = row.Manufacturer.Name;
      if (row.Series?.Name) facets.Series = row.Series.Name;
      if (Array.isArray(row.ProductVariations)) {
        const uniquePackageTypes: string[] = Array.from(
          new Set(
            row.ProductVariations?.map(
              (v): string | undefined => v?.PackageType?.Name
            ).filter((name): name is string => typeof name === 'string')
          )
        );

        if (uniquePackageTypes.length > 0) {
          facets.Packaging = uniquePackageTypes;
        }
      }
      if (row.ProductStatus?.Status)
        facets.PartStatus = row.ProductStatus.Status;

      const parentProductRequest: any = {
        ID: sanitizedParentProductID,
        Name: row.Description?.ProductDescription,
        Active: true,
        Description: row.Description?.DetailedDescription,
        IsParent: true,
        xp: {
          DigiKeyPartNumber: row.ProductVariations?.[0]?.DigiKeyProductNumber,
          Facets: facets,
          Images: [{ ThumbnailUrl: row.PhotoUrl, Url: row.PhotoUrl }],
        },
      };

      try {
        console.log(
          `Posting parent product ${
            row.ManufacturerProductNumber
          } at ${new Date().toISOString()}`
        );
        await sdk.Products.Create(parentProductRequest);
        console.log(
          `Finished parent product ${
            row.ManufacturerProductNumber
          } at ${new Date().toISOString()}`
        );
      } catch (ex) {
        console.log('Parent Product Error', ex);
      }

      productProgress++;
      console.log(`Posted parent product ${productProgress} out of ${total}`);

      // Post catalog-product assignment
      await sdk.Catalogs.SaveProductAssignment({
        ProductID: sanitizedParentProductID,
        CatalogID: 'catalog',
      });

      // Post category-product assignment
      try {
        const categoryProductAssignmentRequest = {
          CategoryID: '6', // bad code alert
          ProductID: sanitizedParentProductID,
        };
        await sdk.Categories.SaveProductAssignment(
          catalogID,
          categoryProductAssignmentRequest
        );
      } catch (ex) {
        console.log('Product Category Assignment Error', ex);
      }

      // Post child products
      for (const variation of row.ProductVariations ?? []) {
        const childProductID = sanitizeID(variation.DigiKeyProductNumber);

        // Create price schedule
        const priceScheduleID = childProductID;
        const priceBreaks =
          variation?.StandardPricing?.map(p => ({
            Quantity: p.BreakQuantity,
            Price: p.UnitPrice,
          })) ?? [];

        const priceScheduleRequest = {
          ID: childProductID,
          Name: variation.PackageType?.Name || 'Default Price Schedule',
          PriceBreaks: priceBreaks,
        };

        console.log('Price Schedule Request', priceScheduleRequest);

        try {
          console.log(
            `Posting price schedule ${priceScheduleID} at ${new Date().toISOString()}`
          );
          await sdk.PriceSchedules.Create(priceScheduleRequest);
          console.log(
            `Finished price schedule ${priceScheduleID} at ${new Date().toISOString()}`
          );
        } catch (ex) {
          console.log('Price Schedule Error', ex);
        }

        const childProductRequest: any = {
          ID: childProductID,
          DefaultPriceScheduleID: childProductID,
          Name: row.Description?.ProductDescription,
          Active: true,
          Description: row.Description?.DetailedDescription,
          ParentID: sanitizedParentProductID,
        };

        try {
          console.log(
            `Posting child product ${childProductID} at ${new Date().toISOString()}`
          );
          await sdk.Products.Create(childProductRequest);
          console.log(
            `Finished child product ${childProductID} at ${new Date().toISOString()}`
          );
        } catch (ex) {
          console.log('Child Product Error', ex);
        }
      }
    }

    await helpers.log(productErrors);
    helpers.log(productErrors, 'digikey-product-import-errors');
    console.log('done');
  }
}

// invoke the proper function here, then debug in the debug panel
seedOCOrgWithProductData();
