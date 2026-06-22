/**
 * Script for the "D3 Scatter Chart Data" Transform data resource
 * (table: sys_ux_data_broker_transform, "Mutates server data" = false).
 *
 * Paste this into the data resource's Script field. `input` is an object whose
 * keys are the data resource's Properties (see d3-scatter-chart-data.properties.json).
 * The returned value is the data resource output, bound in UI Builder via
 *   @data.<data_resource_name>.output
 * to the component's "Data · Series data" property.
 *
 * This resource reshapes an array of already-fetched rows (e.g. bound from a
 * "Look up records" data resource on `input.rows`) into the scatter x/y(/r)
 * series shape. All heavy lifting lives in the global D3ScatterData Script
 * Include.
 *
 * To aggregate a table directly instead (one x/y point per group), swap the body
 * for:  return new global.D3ScatterData().fromAggregate(input);
 * and expose the fromAggregate inputs in the Properties field.
 */
function transform(input) {
	return new global.D3ScatterData().fromRows(input.rows, input);
}
