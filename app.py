import streamlit as st
import pandas as pd
import numpy as np

# Set page config for a professional look
st.set_page_config(layout="wide", page_title="V2G Fleet Simulator")

def get_base_data():
    """Generates the 24-hour 'world' data (grid load, solar, and price)."""
    
    # 1. Create 24-hour index
    hours = np.arange(24)
    data = pd.DataFrame(index=hours)
    data.index.name = "hour"
    
    # 2. Generate Base Grid Load (MW) - Low at night, two peaks
    base_load = (
        np.sin((hours - 8) * (2 * np.pi / 24)) * 150  # Morning peak
        + np.sin((hours - 18) * (2 * np.pi / 24)) * 200 # Evening peak
        + 500  # Base constant load
        + np.random.rand(24) * 30 # Noise
    )
    data['base_grid_load_mw'] = base_load.astype(int)
    
    # 3. Generate Solar Generation (MW) - Bell curve
    solar_gen = np.maximum(0, -np.cos((hours - 12) * (2 * np.pi / 24)) * 100 + -50) * 1.5
    data['solar_generation_mw'] = solar_gen.astype(int)
    
    # 4. Calculate Net Load (This is the "problem" to solve)
    data['net_load_mw'] = data['base_grid_load_mw'] - data['solar_generation_mw']
    
    # 5. Generate Dynamic Pricing ($/MWh) - Correlated with net load
    price = (data['net_load_mw'] / data['net_load_mw'].max()) * 150 + 30 # Base price $30, max $180
    data['price_per_mwh'] = price.astype(int)
    
    return data

def run_dumb_charging(base_data, fleet_params):
    """
    ALGORITHM 1: Dumb Charging
    Logic: As soon as a vehicle plugs in, charge at max speed until full.
    """
    data = base_data.copy()
    
    # Unpack parameters
    num_vehicles = fleet_params['num_vehicles']
    battery_size_kwh = fleet_params['battery_size_kwh']
    charge_rate_kw = fleet_params['charge_rate_kw']
    daily_need_kwh = fleet_params['daily_need_kwh']
    start_hour = fleet_params['start_hour']
    end_hour = fleet_params['end_hour']
    
    # Initialize fleet state
    total_energy_needed_kwh = num_vehicles * daily_need_kwh
    total_energy_delivered_kwh = 0
    
    # Initialize output columns
    data['fleet_load_mw'] = 0.0
    data['fleet_soc_percent'] = 0.0
    
    # Loop through each hour of the day
    for hour in data.index:
        # Check if fleet is parked and available to charge
        if hour >= start_hour or hour < end_hour:
            if total_energy_delivered_kwh < total_energy_needed_kwh:
                # Calculate max possible charge this hour
                charge_power_kw = num_vehicles * charge_rate_kw
                energy_to_deliver_kwh = charge_power_kw * 1  # (1 hour)
                
                # Don't over-charge
                energy_to_deliver_kwh = min(energy_to_deliver_kwh, total_energy_needed_kwh - total_energy_delivered_kwh)
                
                # Update fleet state
                total_energy_delivered_kwh += energy_to_deliver_kwh
                
                # Update DataFrame (convert kW to MW for the grid)
                data.loc[hour, 'fleet_load_mw'] = energy_to_deliver_kwh / 1000.0 

        data.loc[hour, 'fleet_soc_percent'] = (total_energy_delivered_kwh / total_energy_needed_kwh) * 100
        
    # Calculate final metrics
    data['final_grid_load_mw'] = data['net_load_mw'] + data['fleet_load_mw']
    data['hourly_cost_usd'] = data['final_grid_load_mw'] * data['price_per_mwh']
    
    total_cost = (data['fleet_load_mw'] * data['price_per_mwh']).sum()
    peak_load = data['final_grid_load_mw'].max()
    fleet_ready = total_energy_delivered_kwh >= total_energy_needed_kwh
    
    return data, total_cost, peak_load, fleet_ready

def run_smart_charging(base_data, fleet_params):
    """
    ALGORITHM 2: Smart Charging (Valley-Filling)
    Logic: Only charge when the price is below a certain threshold (or in the cheapest X hours).
    """
    data = base_data.copy()
    
    num_vehicles = fleet_params['num_vehicles']
    charge_rate_kw = fleet_params['charge_rate_kw']
    daily_need_kwh = fleet_params['daily_need_kwh']
    start_hour = fleet_params['start_hour']
    end_hour = fleet_params['end_hour']
    
    total_energy_needed_kwh = num_vehicles * daily_need_kwh
    total_energy_delivered_kwh = 0
    
    data['fleet_load_mw'] = 0.0
    data['fleet_soc_percent'] = 0.0
    
    # Get available charging hours (e.g., 7 PM to 7 AM)
    available_hours = [h for h in data.index if h >= start_hour or h < end_hour]
    
    # Sort available hours by the cheapest price first
    cheapest_hours = data.loc[available_hours].sort_values(by='price_per_mwh').index
    
    # Charge only in the cheapest hours until the fleet is full
    for hour in cheapest_hours:
        if total_energy_delivered_kwh < total_energy_needed_kwh:
            # Calculate max possible charge this hour
            charge_power_kw = num_vehicles * charge_rate_kw
            energy_to_deliver_kwh = charge_power_kw * 1  # (1 hour)
            
            # Don't over-charge
            energy_to_deliver_kwh = min(energy_to_deliver_kwh, total_energy_needed_kwh - total_energy_delivered_kwh)
            
            # Update fleet state
            total_energy_delivered_kwh += energy_to_deliver_kwh
            
            # Update DataFrame
            data.loc[hour, 'fleet_load_mw'] = energy_to_deliver_kwh / 1000.0

    # Calculate SoC for all hours for the chart
    data = data.sort_index()
    soc_cumulative = data['fleet_load_mw'].cumsum() * 1000 # convert back to kWh
    data['fleet_soc_percent'] = (soc_cumulative / total_energy_needed_kwh) * 100

    # Calculate final metrics
    data['final_grid_load_mw'] = data['net_load_mw'] + data['fleet_load_mw']
    data['hourly_cost_usd'] = data['final_grid_load_mw'] * data['price_per_mwh']
    
    total_cost = (data['fleet_load_mw'] * data['price_per_mwh']).sum()
    peak_load = data['final_grid_load_mw'].max()
    fleet_ready = total_energy_delivered_kwh >= total_energy_needed_kwh
    
    return data, total_cost, peak_load, fleet_ready

def run_v2g_charging(base_data, fleet_params):
    """
    ALGORITHM 3: V2G (Peak-Shaving)
    Logic: 
    1. Discharge (sell) during the most expensive peak hours.
    2. Charge (buy) during the cheapest off-peak hours.
    """
    data = base_data.copy()
    
    num_vehicles = fleet_params['num_vehicles']
    charge_rate_kw = fleet_params['charge_rate_kw']
    daily_need_kwh = fleet_params['daily_need_kwh']
    start_hour = fleet_params['start_hour']
    end_hour = fleet_params['end_hour']
    
    # V2G specific params
    discharge_rate_kw = charge_rate_kw * 0.8 # Assume discharge is slightly less efficient
    v2g_energy_to_sell_kwh = (daily_need_kwh * 0.3) * num_vehicles # Sell 30% of daily need during peak
    
    # Fleet needs to be charged for daily driving + what it sold
    total_energy_needed_kwh = (num_vehicles * daily_need_kwh) + v2g_energy_to_sell_kwh
    
    total_energy_delivered_kwh = 0
    total_energy_sold_kwh = 0
    
    data['fleet_load_mw'] = 0.0
    
    # Get available hours
    available_hours = [h for h in data.index if h >= start_hour or h < end_hour]
    
    # Find most expensive hours TO SELL (e.g., top 2)
    expensive_hours = data.loc[available_hours].sort_values(by='price_per_mwh', ascending=False).index
    sell_hours = expensive_hours[:2] # Sell during the 2 most expensive hours
    
    # Find cheapest hours TO BUY
    cheapest_hours = data.loc[available_hours].sort_values(by='price_per_mwh', ascending=True).index
    
    # --- Step 1: V2G Discharge (Sell Power) ---
    for hour in sell_hours:
        if total_energy_sold_kwh < v2g_energy_to_sell_kwh:
            sell_power_kw = num_vehicles * discharge_rate_kw
            energy_to_sell_kwh = sell_power_kw * 1 # 1 hour
            
            energy_to_sell_kwh = min(energy_to_sell_kwh, v2g_energy_to_sell_kwh - total_energy_sold_kwh)
            
            total_energy_sold_kwh += energy_to_sell_kwh
            
            # Update DataFrame (NEGATIVE load = selling to grid)
            data.loc[hour, 'fleet_load_mw'] = -energy_to_sell_kwh / 1000.0

    # --- Step 2: Smart Charge (Buy Power) ---
    for hour in cheapest_hours:
        # Don't charge and discharge in the same hour (though logic prevents this)
        if hour not in sell_hours:
            if total_energy_delivered_kwh < total_energy_needed_kwh:
                charge_power_kw = num_vehicles * charge_rate_kw
                energy_to_deliver_kwh = charge_power_kw * 1
                
                energy_to_deliver_kwh = min(energy_to_deliver_kwh, total_energy_needed_kwh - total_energy_delivered_kwh)
                
                total_energy_delivered_kwh += energy_to_deliver_kwh
                
                # Update DataFrame (POSITIVE load = buying from grid)
                data.loc[hour, 'fleet_load_mw'] = energy_to_deliver_kwh / 1000.0

    # Calculate SoC
    soc_cumulative = data['fleet_load_mw'].cumsum() * 1000 # in kWh
    # Adjust for V2G: we start by selling, so our "cumulative" is different
    # A simpler way for the graph:
    data['fleet_soc_kwh'] = soc_cumulative
    data['fleet_soc_percent'] = 100 * soc_cumulative / (num_vehicles * daily_need_kwh)


    # Calculate final metrics
    data['final_grid_load_mw'] = data['net_load_mw'] + data['fleet_load_mw']
    
    # Cost is fleet load * price. Selling (negative load) * high price = negative cost (profit)
    total_cost = (data['fleet_load_mw'] * data['price_per_mwh']).sum()
    peak_load = data['final_grid_load_mw'].max()
    fleet_ready = total_energy_delivered_kwh >= total_energy_needed_kwh
    
    return data, total_cost, peak_load, fleet_ready

# =============================================================================
# Main Streamlit App UI
# =============================================================================

st.title("🔋 V2G Fleet & Grid Balancing Simulator")
st.markdown("A software prototype to model the grid impact of different EV fleet charging strategies.")

# --- Sidebar for User Controls ---
st.sidebar.title("🛠️ Simulation Controls")

st.sidebar.header("1. Fleet Parameters")
fleet_params = {}
fleet_params['num_vehicles'] = st.sidebar.slider("Number of Vehicles", 10, 500, 100)
fleet_params['battery_size_kwh'] = st.sidebar.slider("Battery Size (kWh)", 40, 200, 70)
fleet_params['charge_rate_kw'] = st.sidebar.slider("Charger Power (kW)", 7, 50, 22)
fleet_params['daily_need_kwh'] = st.sidebar.slider("Avg. Daily Energy Need (kWh)", 20, 100, 40)

st.sidebar.header("2. Fleet Schedule")
fleet_params['start_hour'] = st.sidebar.slider("Fleet Parks @ (Hour)", 0, 23, 19) # 7 PM
fleet_params['end_hour'] = st.sidebar.slider("Fleet Leaves @ (Hour)", 0, 23, 7)   # 7 AM

st.sidebar.header("3. Strategy")
strategy = st.sidebar.selectbox(
    "Select Charging Strategy",
    ("Dumb Charging", "Smart Charging (Valley-Fill)", "V2G (Peak-Shave)")
)

# --- Main App Body ---
if st.button("Run Simulation"):
    
    # 1. Get the base "world"
    base_data = get_base_data()
    
    # 2. Run the selected algorithm
    if strategy == "Dumb Charging":
        data, total_cost, peak_load, fleet_ready = run_dumb_charging(base_data, fleet_params)
        st.subheader(f"Results for: {strategy} 📈")
    elif strategy == "Smart Charging (Valley-Fill)":
        data, total_cost, peak_load, fleet_ready = run_smart_charging(base_data, fleet_params)
        st.subheader(f"Results for: {strategy} 💡")
    elif strategy == "V2G (Peak-Shave)":
        data, total_cost, peak_load, fleet_ready = run_v2g_charging(base_data, fleet_params)
        st.subheader(f"Results for: {strategy} ⚡️")

    # 3. Display the "Score Card"
    st.markdown("### 📊 Key Performance Metrics")
    col1, col2, col3 = st.columns(3)
    
    # Format cost (V2G can be negative/profit)
    cost_color = "inverse" if total_cost < 0 else "normal"
    cost_text = f"${total_cost:,.2f}"
    if total_cost < 0:
        cost_text = f"-${-total_cost:,.2f} (Profit)"
        
    col1.metric("Total Fleet Energy Cost", cost_text, delta_color=cost_color)
    
    original_peak = base_data['net_load_mw'].max()
    peak_delta = f"{((peak_load - original_peak) / original_peak) * 100:.1f}% vs. original"
    col2.metric("New Grid Peak Load", f"{peak_load:,.0f} MW", delta=peak_delta)
    
    ready_text = "YES ✅" if fleet_ready else "NO ❌"
    col3.metric("Fleet Charged by Morning?", ready_text)

    # 4. Display the Main Graph
    st.markdown("### 📉 24-Hour Grid Load Profile")
    
    # Columns to plot
    chart_data = data[['net_load_mw', 'final_grid_load_mw', 'fleet_load_mw']]
    chart_data = chart_data.rename(columns={
        'net_load_mw': 'Net Load (No Fleet)',
        'final_grid_load_mw': 'Final Grid Load (With Fleet)',
        'fleet_load_mw': 'Fleet Load (Charge/Discharge)'
    })
    
    st.line_chart(chart_data)
    
    # 5. Display the Price & SoC Graphs
    st.markdown("### 💰 Price & Fleet Charge State")
    col1, col2 = st.columns(2)
    
    with col1:
        st.bar_chart(data['price_per_mwh'], use_container_width=True)
    with col2:
        st.line_chart(data['fleet_soc_percent'], use_container_width=True)


    # 6. Show the raw data
    st.markdown("### 🗃️ Raw Simulation Data")
    st.dataframe(data.style.format("{:.2f}"))

else:
    st.info("Click 'Run Simulation' in the sidebar to start.")
    st.markdown("---")
    st.subheader("About This Prototype")
    st.write("""
    This tool models three different strategies for charging an electric vehicle fleet:
    
    1.  **Dumb Charging:** The baseline. All vehicles plug in and charge immediately at 7 PM, creating a massive new grid peak.
    2.  **Smart Charging (Valley-Fill):** An "autonomous" agent that *perceives* the electricity price. It waits and charges the entire fleet *only* during the cheapest off-peak hours (e.g., 1 AM - 5 AM).
    3.  **V2G (Peak-Shave):** The most advanced agent. It *perceives* peak prices and *acts* by **selling power back to the grid** (discharging) during the 7 PM peak. It then re-charges the fleet (plus the sold energy) during the 2 AM off-peak.
    
    Use the controls in the sidebar to change the simulation parameters and see the effect on cost and the grid.
    """)

